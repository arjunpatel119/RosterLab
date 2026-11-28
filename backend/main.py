from datetime import datetime, timezone
from itertools import combinations
import re
import time
from typing import Any, Dict, List, Optional, Tuple
import unicodedata

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx
import nflreadpy as nfl
import polars as pl

app = FastAPI(title="RosterLab API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

FANTASYCALC_URL = "https://api.fantasycalc.com/values/current"
ESPN_NFL_NEWS_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?limit=70"
CACHE_TTL_SECONDS = 3 * 60 * 60  # Refresh at most once every 3 hours per FantasyCalc terms
NEWS_TTL_SECONDS = 15 * 60

_FC_CACHE: Dict[Tuple[bool, str, int, float], Tuple[float, Dict[str, Any]]] = {}
_NEWS_CACHE: Tuple[float, List[Dict[str, Any]]] = (0.0, [])

# Load & cache 2026 nflverse ID crosswalk + Expected Fantasy Points
ID_MAP = nfl.load_ff_playerids().select(["espn_id", "gsis_id", "name", "position", "team"])
OPP_DATA = nfl.load_ff_opportunity(seasons=[2026])

try:
    INJ_DF = nfl.load_injuries(seasons=[2026])
except Exception:
    INJ_DF = None

PLAYER_EFFICIENCY = (
    OPP_DATA.group_by("player_id")
    .agg([
        pl.col("total_fantasy_points").sum().round(1).alias("actual_pts"),
        pl.col("total_fantasy_points_exp").sum().round(1).alias("expected_pts"),
        pl.col("rec_air_yards").sum().round(0).alias("air_yards"),
        pl.len().alias("games"),
    ])
    .filter(pl.col("games") >= 3)
    .with_columns([
        (pl.col("actual_pts") - pl.col("expected_pts")).round(1).alias("luck_delta"),
        (pl.col("actual_pts") / pl.col("games")).round(1).alias("actual_ppg"),
        (pl.col("expected_pts") / pl.col("games")).round(1).alias("expected_ppg"),
        ((pl.col("actual_pts") - pl.col("expected_pts")) / pl.col("games")).round(1).alias("luck_delta_ppg"),
    ])
)

ENRICHED_PLAYERS = ID_MAP.join(
    PLAYER_EFFICIENCY, left_on="gsis_id", right_on="player_id", how="inner"
)

INJURY_STATUS_MAP: Dict[str, Dict[str, str]] = {}
if INJ_DF is not None and not INJ_DF.is_empty():
    try:
        cols = set(INJ_DF.columns)
        name_col = "full_name" if "full_name" in cols else ("player_name" if "player_name" in cols else None)
        status_col = "report_status" if "report_status" in cols else ("injury_status" if "injury_status" in cols else None)
        detail_col = "injury" if "injury" in cols else ("designation" if "designation" in cols else None)
        if name_col and status_col:
            for row in INJ_DF.tail(500).to_dicts():
                pname = str(row.get(name_col) or "").strip()
                pstat = str(row.get(status_col) or "").strip().upper()
                pdetail = str(row.get(detail_col) or "").strip() if detail_col else ""
                if pname and pstat:
                    norm_p = re.sub(
                        r"[^a-z0-9 ]+",
                        "",
                        unicodedata.normalize("NFKD", pname).encode("ascii", "ignore").decode("ascii").lower(),
                    ).strip()
                    if norm_p:
                        INJURY_STATUS_MAP[norm_p] = {
                            "status": pstat,
                            "detail": pdetail,
                        }
    except Exception:
        INJURY_STATUS_MAP = {}


def _normalize_name(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode("ascii")
    cleaned = re.sub(r"[^a-z0-9 ]+", "", ascii_name.lower())
    cleaned = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


@app.get("/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok"}


def _parse_trade_deadline(settings: Dict[str, Any]) -> Dict[str, Any]:
    trade_settings = settings.get("tradeSettings") or {}
    raw_deadline = trade_settings.get("deadlineDate")
    now_ms = int(time.time() * 1000)

    if raw_deadline and int(raw_deadline) > 0:
        deadline_ms = int(raw_deadline)
        dt = datetime.fromtimestamp(deadline_ms / 1000.0, tz=timezone.utc)
        return {
            "has_deadline": True,
            "deadline_ms": deadline_ms,
            "deadline_date": dt.strftime("%b %d, %Y"),
            "is_passed": now_ms >= deadline_ms,
        }

    return {
        "has_deadline": False,
        "deadline_ms": None,
        "deadline_date": "No Deadline",
        "is_passed": False,
    }


async def _get_injury_and_suspension_news() -> List[Dict[str, Any]]:
    global _NEWS_CACHE
    now = time.time()
    if _NEWS_CACHE[1] and (now - _NEWS_CACHE[0]) < NEWS_TTL_SECONDS:
        return _NEWS_CACHE[1]

    items: List[Dict[str, Any]] = []
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(ESPN_NFL_NEWS_URL, headers={"User-Agent": "Mozilla/5.0"})
        if resp.status_code == 200:
            payload = resp.json()
            for art in payload.get("articles") or []:
                headline = (art.get("headline") or "").strip()
                desc = (art.get("description") or "").strip()
                combined = f"{headline} {desc}".lower()

                is_suspension = bool(
                    re.search(r"\bsuspend\w*\b|\bsuspension\b|\bviolation\b|\bped\b|\bdrug\b", combined)
                )
                is_injury = bool(
                    re.search(
                        r"\binjur\w*\b|\bout\b|\bdoubtful\b|\bquestionable\b|\bconcussion\b|\bhamstring\b|\bankle\b|\bknee\b|\bshoulder\b|\bacl\b|\bmcl\b|\bhip\b|\brib\b|\bhand\b|\bfinger\b|\bfoot\b|\bcalf\b|\bgroin\b|\bquad\b|\bir\b|\binjured reserve\b",
                        combined,
                    )
                )

                if not (is_suspension or is_injury):
                    continue

                tag = "SUSPENSION" if is_suspension else "INJURY"
                link = ((art.get("links") or {}).get("web") or {}).get("href") or ""
                published = str(art.get("published") or "")[:10]
                items.append({
                    "id": str(art.get("id") or len(items)),
                    "tag": tag,
                    "headline": headline,
                    "description": desc,
                    "published": published,
                    "url": link,
                })
                if len(items) >= 30:
                    break
    except Exception:
        if _NEWS_CACHE[1]:
            return _NEWS_CACHE[1]

    _NEWS_CACHE = (now, items)
    return items


def _format_status_label(raw_code: str, has_news: bool) -> str:
    code = (raw_code or "").upper()
    if code in {"SUSP", "SUSPENDED"}:
        return "Suspended"
    if code in {"IR", "INJURED RESERVE"}:
        return "IR"
    if code in {"OUT", "O"}:
        return "Out"
    if code in {"DOUBTFUL", "D"}:
        return "Doubtful"
    if code in {"QUESTIONABLE", "Q"}:
        return "Questionable"
    if code:
        return code.title()
    if has_news:
        return "Latest Update"
    return "Healthy"


def _attach_injury_status(player: Dict[str, Any], news_items: List[Dict[str, Any]]) -> Dict[str, Any]:
    norm = _normalize_name(str(player.get("name", "")))
    inj_meta = INJURY_STATUS_MAP.get(norm) or {}
    raw_status = inj_meta.get("status", "")
    detail = inj_meta.get("detail", "")
    headline = ""
    description = ""
    published = ""
    url = ""

    parts = norm.split()
    last_name = parts[-1] if parts else ""
    if len(last_name) >= 4:
        for item in news_items:
            text = f"{item.get('headline', '')} {item.get('description', '')}".lower()
            if norm in text or last_name in text:
                if item.get("tag") == "SUSPENSION":
                    raw_status = raw_status or "SUSP"
                headline = item.get("headline", "")
                description = item.get("description", "")
                published = item.get("published", "")
                url = item.get("url", "")
                break

    status_label = _format_status_label(raw_status, bool(headline))
    if not headline and detail:
        headline = f"{player.get('name', 'Player')} listed as {status_label} ({detail})."
    elif not headline and status_label != "Healthy":
        headline = f"{player.get('name', 'Player')} currently carries a {status_label} designation."
    elif not headline:
        headline = f"No active injury or suspension flags for {player.get('name', 'Player')}."

    enriched = dict(player)
    enriched["injury_status"] = status_label
    enriched["injury_headline"] = headline
    enriched["injury_description"] = description
    enriched["injury_published"] = published
    enriched["injury_url"] = url
    return enriched


async def _get_fantasycalc_bundle(
    num_teams: int = 10,
    ppr: float = 1.0,
    num_qbs: str = "1",
    is_dynasty: bool = False,
) -> Dict[str, Any]:
    supported_teams = (
        10
        if num_teams < 9
        else (14 if num_teams > 13 else 12 if num_teams not in {8, 10, 12, 14} else num_teams)
    )
    key = (is_dynasty, num_qbs, supported_teams, ppr)
    now = time.time()

    cached = _FC_CACHE.get(key)
    if cached and (now - cached[0]) < CACHE_TTL_SECONDS:
        return cached[1]

    params = {
        "isDynasty": str(is_dynasty).lower(),
        "numQbs": num_qbs,
        "numTeams": supported_teams,
        "ppr": ppr,
        "tep": "none",
    }

    lookup: Dict[str, Dict[str, Any]] = {}
    market_players: List[Dict[str, Any]] = []

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(FANTASYCALC_URL, params=params)
        if resp.status_code == 200:
            rows = resp.json()
            if isinstance(rows, list):
                for row in rows:
                    p_obj = row.get("player") or {}
                    raw_name = (p_obj.get("name") or "").strip()
                    norm = _normalize_name(raw_name)
                    pos = (p_obj.get("position") or "").upper()
                    if not norm or pos not in {"QB", "RB", "WR", "TE"}:
                        continue

                    val = float(row.get("value") or 0.0)
                    trend_30 = float(row.get("trend30Day") or 0.0)
                    entry = {
                        "fc_id": str(p_obj.get("id") or norm),
                        "espn_id": str(p_obj.get("espnId") or f"fc-{norm}"),
                        "name": raw_name,
                        "position": pos,
                        "team": (p_obj.get("maybeTeam") or "FA").upper(),
                        "fc_value": round(val, 1),
                        "overall_rank": row.get("overallRank"),
                        "position_rank": row.get("positionRank"),
                        "trend_30d": round(trend_30, 1),
                    }
                    market_players.append(entry)

                    if norm not in lookup or entry["fc_value"] > lookup[norm]["fc_value"]:
                        lookup[norm] = entry
                    pos_key = f"{norm}:{pos}"
                    if pos_key not in lookup or entry["fc_value"] > lookup[pos_key]["fc_value"]:
                        lookup[pos_key] = entry
    except Exception:
        if cached:
            return cached[1]

    market_players.sort(key=lambda item: item["fc_value"], reverse=True)
    bundle = {
        "lookup": lookup,
        "market_players": market_players[:180],
    }
    _FC_CACHE[key] = (now, bundle)
    return bundle


def _attach_fc_value(player: Dict[str, Any], fc_lookup: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    norm = _normalize_name(str(player.get("name", "")))
    pos = str(player.get("position", "")).upper()
    meta = fc_lookup.get(f"{norm}:{pos}") or fc_lookup.get(norm)
    fc_val = float(meta["fc_value"]) if meta else 0.0
    enriched = dict(player)
    enriched["fc_value"] = round(fc_val, 1)
    enriched["overall_rank"] = meta.get("overall_rank") if meta else None
    enriched["position_rank"] = meta.get("position_rank") if meta else None
    enriched["trend_30d"] = meta.get("trend_30d", 0.0) if meta else 0.0
    return enriched


def _compute_rosterlab_composite(player: Dict[str, Any]) -> float:
    fc_val = float(player.get("fc_value", 0.0))
    actual_ppg = float(player.get("actual_ppg", 0.0))
    trend_30 = float(player.get("trend_30d", 0.0))
    return round(fc_val + (actual_ppg * 65.0) + (trend_30 * 0.25), 1)


def generate_fantasycalc_trades(teams: List[Dict[str, Any]], max_per_team: int = 6) -> List[Dict[str, Any]]:
    suggestions: List[Dict[str, Any]] = []
    skill_positions = {"QB", "RB", "WR", "TE"}

    for team_a in teams:
        a_id = team_a["roster_id"]
        a_owner = team_a["owner"]
        a_pool = sorted(
            [
                p
                for p in team_a.get("players", [])
                if p.get("position") in skill_positions and float(p.get("fc_value", 0.0)) >= 350
            ],
            key=lambda p: _compute_rosterlab_composite(p),
            reverse=True,
        )[:9]
        team_candidates: List[Dict[str, Any]] = []

        for team_b in teams:
            if team_b["roster_id"] == a_id:
                continue

            b_id = team_b["roster_id"]
            b_owner = team_b["owner"]
            b_pool = sorted(
                [
                    p
                    for p in team_b.get("players", [])
                    if p.get("position") in skill_positions and float(p.get("fc_value", 0.0)) >= 350
                ],
                key=lambda p: _compute_rosterlab_composite(p),
                reverse=True,
            )[:9]

            for give in a_pool:
                g_val = float(give.get("fc_value", 0.0))
                for get in b_pool:
                    if str(give.get("espn_id")) == str(get.get("espn_id")):
                        continue
                    t_val = float(get.get("fc_value", 0.0))
                    if g_val <= 0 or t_val <= 0:
                        continue

                    diff = t_val - g_val
                    ratio = max(g_val, t_val) / min(g_val, t_val)
                    if ratio <= 1.22 and -450 <= diff <= 1500:
                        ppg_diff = round(
                            float(get.get("actual_ppg", 0.0)) - float(give.get("actual_ppg", 0.0)),
                            1,
                        )
                        comp_diff = round(
                            _compute_rosterlab_composite(get) - _compute_rosterlab_composite(give),
                            1,
                        )
                        team_candidates.append({
                            "trade_type": "1-for-1",
                            "team_a_id": a_id,
                            "team_a_owner": a_owner,
                            "give_player": give,
                            "give_players": [give],
                            "team_b_id": b_id,
                            "team_b_owner": b_owner,
                            "get_player": get,
                            "get_players": [get],
                            "box_score_diff": ppg_diff,
                            "net_xfp_gain": round(diff / 100.0, 1),
                            "value_diff": round(diff, 0),
                            "composite_diff": comp_diff,
                            "same_position": give.get("position") == get.get("position"),
                            "_score": (1.22 - ratio) * 1000 + max(diff, 0) * 0.25 + max(comp_diff, 0) * 0.1,
                        })

            for g1, g2 in combinations(a_pool[:7], 2):
                g_sum = float(g1.get("fc_value", 0.0)) + float(g2.get("fc_value", 0.0))
                g_ppg = float(g1.get("actual_ppg", 0.0)) + float(g2.get("actual_ppg", 0.0))
                g_comp = _compute_rosterlab_composite(g1) + _compute_rosterlab_composite(g2)
                for get in b_pool[:6]:
                    if str(get.get("espn_id")) in {str(g1.get("espn_id")), str(g2.get("espn_id"))}:
                        continue
                    t_val = float(get.get("fc_value", 0.0))
                    if t_val < max(float(g1.get("fc_value", 0.0)), float(g2.get("fc_value", 0.0))) * 0.9:
                        continue
                    if g_sum <= 0 or t_val <= 0:
                        continue

                    diff = (t_val + 650) - g_sum
                    if -1200 <= diff <= 1500:
                        ppg_diff = round(float(get.get("actual_ppg", 0.0)) - g_ppg, 1)
                        comp_diff = round(_compute_rosterlab_composite(get) - g_comp, 1)
                        team_candidates.append({
                            "trade_type": "2-for-1",
                            "team_a_id": a_id,
                            "team_a_owner": a_owner,
                            "give_player": g1,
                            "give_players": [g1, g2],
                            "team_b_id": b_id,
                            "team_b_owner": b_owner,
                            "get_player": get,
                            "get_players": [get],
                            "box_score_diff": ppg_diff,
                            "net_xfp_gain": round((t_val - g_sum) / 100.0, 1),
                            "value_diff": round(t_val - g_sum, 0),
                            "composite_diff": comp_diff,
                            "same_position": False,
                            "_score": 700 - abs(diff) * 0.4,
                        })

            for give in a_pool[:6]:
                g_val = float(give.get("fc_value", 0.0))
                g_ppg = float(give.get("actual_ppg", 0.0))
                g_comp = _compute_rosterlab_composite(give)
                for b1, b2 in combinations(b_pool[:7], 2):
                    if str(give.get("espn_id")) in {str(b1.get("espn_id")), str(b2.get("espn_id"))}:
                        continue
                    t_sum = float(b1.get("fc_value", 0.0)) + float(b2.get("fc_value", 0.0))
                    if g_val < max(float(b1.get("fc_value", 0.0)), float(b2.get("fc_value", 0.0))) * 0.9:
                        continue
                    if g_val <= 0 or t_sum <= 0:
                        continue

                    diff = t_sum - (g_val + 650)
                    if -1200 <= diff <= 1500:
                        t_ppg = float(b1.get("actual_ppg", 0.0)) + float(b2.get("actual_ppg", 0.0))
                        t_comp = _compute_rosterlab_composite(b1) + _compute_rosterlab_composite(b2)
                        ppg_diff = round(t_ppg - g_ppg, 1)
                        comp_diff = round(t_comp - g_comp, 1)
                        team_candidates.append({
                            "trade_type": "1-for-2",
                            "team_a_id": a_id,
                            "team_a_owner": a_owner,
                            "give_player": give,
                            "give_players": [give],
                            "team_b_id": b_id,
                            "team_b_owner": b_owner,
                            "get_player": b1,
                            "get_players": [b1, b2],
                            "box_score_diff": ppg_diff,
                            "net_xfp_gain": round((t_sum - g_val) / 100.0, 1),
                            "value_diff": round(t_sum - g_val, 0),
                            "composite_diff": comp_diff,
                            "same_position": False,
                            "_score": 700 - abs(diff) * 0.4,
                        })

        team_candidates.sort(key=lambda t: t["_score"], reverse=True)
        seen_keys = set()
        kept = 0
        for item in team_candidates:
            sig = (
                item["team_b_id"],
                tuple(sorted(str(p.get("espn_id")) for p in item["give_players"])),
                tuple(sorted(str(p.get("espn_id")) for p in item["get_players"])),
            )
            if sig in seen_keys:
                continue
            seen_keys.add(sig)
            item.pop("_score", None)
            suggestions.append(item)
            kept += 1
            if kept >= max_per_team:
                break

    suggestions.sort(key=lambda t: float(t.get("value_diff", 0.0)), reverse=True)
    return suggestions


def _build_power_rankings(teams: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    raw_rows: List[Dict[str, Any]] = []
    for t in teams:
        pos_totals = {"QB": 0.0, "RB": 0.0, "WR": 0.0, "TE": 0.0}
        rosterlab_score = 0.0
        total_ppg = 0.0

        for p in t.get("players", []):
            pos = str(p.get("position", "")).upper()
            fc_val = float(p.get("fc_value", 0.0))
            if pos in pos_totals:
                pos_totals[pos] = round(pos_totals[pos] + fc_val, 1)
            rosterlab_score += _compute_rosterlab_composite(p)
            total_ppg += float(p.get("actual_ppg", 0.0))

        total_value = round(sum(pos_totals.values()), 1)
        raw_rows.append({
            "roster_id": t["roster_id"],
            "owner": t["owner"],
            "actual_record": t["actual_record"],
            "all_play_record": t["all_play_record"],
            "schedule_luck": t["schedule_luck"],
            "points_for": t.get("points_for", 0.0),
            "points_against": t.get("points_against", 0.0),
            "playoff_odds": t.get("playoff_odds", 50),
            "total_value": total_value,
            "rosterlab_score": round(rosterlab_score, 1),
            "avg_ppg": round(total_ppg, 1),
            "pos_values": pos_totals,
            "pos_ranks": {"QB": 1, "RB": 1, "WR": 1, "TE": 1},
        })

    for pos in ("QB", "RB", "WR", "TE"):
        ordered = sorted(raw_rows, key=lambda r: r["pos_values"][pos], reverse=True)
        for idx, row in enumerate(ordered, start=1):
            row["pos_ranks"][pos] = idx

    raw_rows.sort(key=lambda r: r["rosterlab_score"], reverse=True)
    for rank_idx, row in enumerate(raw_rows, start=1):
        row["power_rank"] = rank_idx

    return raw_rows


def _build_standings_and_bracket(
    teams: List[Dict[str, Any]],
    playoff_team_count: Optional[int],
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Optional[int]]:
    num_teams = max(len(teams), 2)
    valid_spots = (
        playoff_team_count
        if playoff_team_count in {4, 6, 8} and playoff_team_count <= num_teams
        else None
    )
    odds_spots = valid_spots or (4 if num_teams <= 6 else (6 if num_teams <= 12 else 8))
    max_pf = max((float(t.get("points_for", 0.0)) for t in teams), default=1.0) or 1.0

    standings_draft: List[Dict[str, Any]] = []
    for t in teams:
        w = int(t.get("wins", 0))
        l = int(t.get("losses", 0))
        gp = max(w + l, 1)
        win_pct = w / gp
        ap_w = int(t.get("ap_wins", 0))
        ap_l = int(t.get("ap_losses", 0))
        ap_pct = ap_w / max(ap_w + ap_l, 1)
        pf_ratio = float(t.get("points_for", 0.0)) / max_pf

        raw_odds = (win_pct * 52.0) + (ap_pct * 28.0) + (pf_ratio * 22.0)
        if odds_spots >= num_teams:
            raw_odds = max(raw_odds, 85.0)
        odds = int(max(5, min(99, round(raw_odds))))

        standings_draft.append({
            "roster_id": t["roster_id"],
            "owner": t["owner"],
            "wins": w,
            "losses": l,
            "actual_record": t["actual_record"],
            "all_play_record": t["all_play_record"],
            "points_for": round(float(t.get("points_for", 0.0)), 1),
            "points_against": round(float(t.get("points_against", 0.0)), 1),
            "point_diff": round(float(t.get("points_for", 0.0)) - float(t.get("points_against", 0.0)), 1),
            "schedule_luck": t["schedule_luck"],
            "playoff_odds": odds,
        })

    standings_draft.sort(key=lambda s: (s["wins"], s["points_for"]), reverse=True)
    for idx, row in enumerate(standings_draft, start=1):
        row["seed"] = idx
        row["clinched_spot"] = idx <= odds_spots

    # Only build a bracket if playoffTeamCount is explicitly configured for the league
    bracket: List[Dict[str, Any]] = []
    if valid_spots == 6 and len(standings_draft) >= 6:
        s1, s2, s3, s4, s5, s6 = standings_draft[:6]
        bracket = [
            {
                "matchup": "Round 1 • Bye",
                "bye_seed": {"seed": s1["seed"], "owner": s1["owner"], "record": s1["actual_record"], "pf": s1["points_for"]},
                "higher_seed": None,
                "lower_seed": None,
            },
            {
                "matchup": "Round 1 • Matchup A",
                "bye_seed": None,
                "higher_seed": {"seed": s4["seed"], "owner": s4["owner"], "record": s4["actual_record"], "pf": s4["points_for"]},
                "lower_seed": {"seed": s5["seed"], "owner": s5["owner"], "record": s5["actual_record"], "pf": s5["points_for"]},
            },
            {
                "matchup": "Round 1 • Matchup B",
                "bye_seed": None,
                "higher_seed": {"seed": s3["seed"], "owner": s3["owner"], "record": s3["actual_record"], "pf": s3["points_for"]},
                "lower_seed": {"seed": s6["seed"], "owner": s6["owner"], "record": s6["actual_record"], "pf": s6["points_for"]},
            },
            {
                "matchup": "Round 1 • Bye",
                "bye_seed": {"seed": s2["seed"], "owner": s2["owner"], "record": s2["actual_record"], "pf": s2["points_for"]},
                "higher_seed": None,
                "lower_seed": None,
            },
        ]
    elif valid_spots == 4 and len(standings_draft) >= 4:
        s1, s2, s3, s4 = standings_draft[:4]
        bracket = [
            {
                "matchup": "Semifinal 1",
                "bye_seed": None,
                "higher_seed": {"seed": s1["seed"], "owner": s1["owner"], "record": s1["actual_record"], "pf": s1["points_for"]},
                "lower_seed": {"seed": s4["seed"], "owner": s4["owner"], "record": s4["actual_record"], "pf": s4["points_for"]},
            },
            {
                "matchup": "Semifinal 2",
                "bye_seed": None,
                "higher_seed": {"seed": s2["seed"], "owner": s2["owner"], "record": s2["actual_record"], "pf": s2["points_for"]},
                "lower_seed": {"seed": s3["seed"], "owner": s3["owner"], "record": s3["actual_record"], "pf": s3["points_for"]},
            },
        ]
    elif valid_spots == 8 and len(standings_draft) >= 8:
        seeds = standings_draft[:8]
        for idx, (hi, lo) in enumerate([(0, 7), (3, 4), (1, 6), (2, 5)], start=1):
            h, l_seed = seeds[hi], seeds[lo]
            bracket.append({
                "matchup": f"Quarterfinal {idx}",
                "bye_seed": None,
                "higher_seed": {"seed": h["seed"], "owner": h["owner"], "record": h["actual_record"], "pf": h["points_for"]},
                "lower_seed": {"seed": l_seed["seed"], "owner": l_seed["owner"], "record": l_seed["actual_record"], "pf": l_seed["points_for"]},
            })

    return standings_draft, bracket, valid_spots


async def _fetch_espn_data(
    league_id: str,
    espn_s2: Optional[str] = None,
    swid: Optional[str] = None,
) -> Dict[str, Any]:
    url = (
        f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/"
        f"seasons/2026/segments/0/leagues/{league_id}"
    )
    params = [
        ("view", "mSettings"),
        ("view", "mTeam"),
        ("view", "mRoster"),
        ("view", "mMatchup"),
    ]
    cookies: Dict[str, str] = {}
    if espn_s2 and espn_s2.strip():
        cookies["espn_s2"] = espn_s2.strip()
    if swid and swid.strip():
        clean_swid = swid.strip()
        cookies["SWID"] = clean_swid if clean_swid.startswith("{") else f"{{{clean_swid}}}"

    headers = {"User-Agent": "Mozilla/5.0"}

    async with httpx.AsyncClient(timeout=25.0) as client:
        res = await client.get(
            url,
            params=params,
            cookies=cookies if cookies else None,
            headers=headers,
        )

    if res.status_code == 401:
        raise HTTPException(
            status_code=401,
            detail="Private ESPN league: make it Public in ESPN settings or enter espn_s2 & SWID.",
        )
    if res.status_code != 200:
        raise HTTPException(status_code=404, detail="ESPN league not found")

    return res.json()


async def _build_report_from_espn(
    league_id: str,
    data: Dict[str, Any],
    is_dynasty: bool = False,
) -> Dict[str, Any]:
    members = {m["id"]: m.get("displayName", "Manager") for m in data.get("members", [])}
    raw_teams = data.get("teams", [])
    settings = data.get("settings") or {}

    scoring_items = (settings.get("scoringSettings") or {}).get("scoringItems") or []
    ppr = 1.0
    for item in scoring_items:
        if item.get("statId") == 53:
            ppr = float(item.get("points", 1.0) or 1.0)
            break

    sched_settings = settings.get("scheduleSettings") or {}
    playoff_team_count = sched_settings.get("playoffTeamCount")
    trade_deadline = _parse_trade_deadline(settings)

    fc_bundle = await _get_fantasycalc_bundle(
        num_teams=len(raw_teams) or 10,
        ppr=ppr if ppr in {0.0, 0.5, 1.0} else 1.0,
        num_qbs="1",
        is_dynasty=is_dynasty,
    )
    fc_lookup = fc_bundle["lookup"]
    news_items = await _get_injury_and_suspension_news()

    scores_by_week: Dict[int, List[tuple[int, float]]] = {}
    schedule_matchups: List[Dict[str, Any]] = []
    team_name_by_id: Dict[int, str] = {}

    for t in raw_teams:
        tid = int(t["id"])
        owner_id = (t.get("owners") or [None])[0]
        team_name = (t.get("name") or f"{t.get('location', '')} {t.get('nickname', '')}").strip()
        team_name_by_id[tid] = (
            f"{team_name} ({members.get(owner_id, 'Owner')})"
            if team_name
            else members.get(owner_id, f"Team {tid}")
        )

    for m in data.get("schedule", []):
        week = m.get("matchupPeriodId")
        home, away = m.get("home"), m.get("away")
        if home and away:
            h_id = int(home["teamId"])
            a_id = int(away["teamId"])
            h_pts = round(float(home.get("totalPoints", 0) or 0), 1)
            a_pts = round(float(away.get("totalPoints", 0) or 0), 1)
            if week is not None and (h_pts > 0 or a_pts > 0):
                scores_by_week.setdefault(int(week), []).append((h_id, h_pts))
                scores_by_week.setdefault(int(week), []).append((a_id, a_pts))

            schedule_matchups.append({
                "week": int(week or 0),
                "home_id": h_id,
                "home_name": team_name_by_id.get(h_id, f"Team {h_id}"),
                "home_pts": h_pts,
                "away_id": a_id,
                "away_name": team_name_by_id.get(a_id, f"Team {a_id}"),
                "away_pts": a_pts,
            })

    all_play: Dict[int, Dict[str, int]] = {
        int(t["id"]): {"wins": 0, "losses": 0} for t in raw_teams
    }
    for scores in scores_by_week.values():
        for tid, pts in scores:
            w = sum(1 for other_tid, other_pts in scores if other_tid != tid and pts > other_pts)
            l = sum(1 for other_tid, other_pts in scores if other_tid != tid and pts < other_pts)
            all_play[tid]["wins"] += w
            all_play[tid]["losses"] += l

    teams: List[Dict[str, Any]] = []
    for t in raw_teams:
        tid = int(t["id"])
        owner_label = team_name_by_id.get(tid, f"Team {tid}")

        espn_player_ids = [
            str(entry["playerId"])
            for entry in (t.get("roster") or {}).get("entries", [])
            if entry.get("playerId") is not None
        ]

        roster_df = (
            ENRICHED_PLAYERS.filter(pl.col("espn_id").cast(pl.Utf8).is_in(espn_player_ids)).sort("luck_delta")
        )

        record = ((t.get("record") or {}).get("overall")) or {}
        actual_w = int(record.get("wins", 0) or 0)
        actual_l = int(record.get("losses", 0) or 0)
        pf = round(float(record.get("pointsFor", 0.0) or 0.0), 1)
        pa = round(float(record.get("pointsAgainst", 0.0) or 0.0), 1)
        ap_w = all_play[tid]["wins"]
        ap_l = all_play[tid]["losses"]
        expected_w = (
            round((ap_w / (ap_w + ap_l)) * (actual_w + actual_l), 1)
            if (ap_w + ap_l) > 0
            else 0.0
        )

        players_list: List[Dict[str, Any]] = []
        for p in roster_df.to_dicts():
            enriched = _attach_fc_value({**p, "espn_id": str(p.get("espn_id", ""))}, fc_lookup)
            enriched = _attach_injury_status(enriched, news_items)
            enriched["rosterlab_score"] = _compute_rosterlab_composite(enriched)
            players_list.append(enriched)

        teams.append({
            "roster_id": tid,
            "owner": owner_label,
            "wins": actual_w,
            "losses": actual_l,
            "ap_wins": ap_w,
            "ap_losses": ap_l,
            "points_for": pf,
            "points_against": pa,
            "actual_record": f"{actual_w}-{actual_l}",
            "all_play_record": f"{ap_w}-{ap_l}-0",
            "schedule_luck": round(actual_w - expected_w, 1),
            "players": players_list,
        })

    standings, playoff_bracket, valid_playoff_spots = _build_standings_and_bracket(
        teams,
        int(playoff_team_count) if playoff_team_count is not None else None,
    )
    odds_by_id = {s["roster_id"]: s["playoff_odds"] for s in standings}
    for t in teams:
        t["playoff_odds"] = odds_by_id.get(t["roster_id"], 50)

    sorted_teams = sorted(teams, key=lambda x: x["schedule_luck"], reverse=True)
    trades = generate_fantasycalc_trades(sorted_teams, max_per_team=6)
    power_rankings = _build_power_rankings(sorted_teams)
    status = data.get("status") or {}
    week = int(status.get("currentMatchupPeriod") or status.get("latestScoringPeriod") or 1)

    schedule_matchups.sort(key=lambda m: (m["week"], m["home_id"]))

    return {
        "league_name": settings.get("name") or f"ESPN League {league_id}",
        "week": week,
        "season": "2026",
        "is_dynasty": is_dynasty,
        "playoff_team_count": valid_playoff_spots,
        "trade_deadline": trade_deadline,
        "teams": sorted_teams,
        "standings": standings,
        "playoff_bracket": playoff_bracket,
        "schedule": schedule_matchups,
        "power_rankings": power_rankings,
        "market_players": fc_bundle["market_players"],
        "injury_news": news_items,
        "trades": trades,
    }


@app.get("/api/espn/{league_id}")
async def analyze_espn_league(
    league_id: str,
    espn_s2: Optional[str] = Query(default=None),
    swid: Optional[str] = Query(default=None),
    is_dynasty: bool = Query(default=False),
) -> Dict[str, Any]:
    data = await _fetch_espn_data(league_id=league_id, espn_s2=espn_s2, swid=swid)
    return await _build_report_from_espn(league_id=league_id, data=data, is_dynasty=is_dynasty)


@app.post("/api/espn/{league_id}/recap")
async def generate_espn_recap(
    league_id: str,
    espn_s2: Optional[str] = Query(default=None),
    swid: Optional[str] = Query(default=None),
    is_dynasty: bool = Query(default=False),
) -> Dict[str, Any]:
    data = await _fetch_espn_data(league_id=league_id, espn_s2=espn_s2, swid=swid)
    report = await _build_report_from_espn(league_id=league_id, data=data, is_dynasty=is_dynasty)
    teams = report["teams"]

    lines: List[str] = [
        f"{report['league_name']} — Week {report['week']} ({report['season']}) Recap",
        "",
    ]

    if report.get("standings"):
        leader = report["standings"][0]
        lines.append(
            f"#1 Seed: {leader['owner']} ({leader['actual_record']}, {leader['points_for']:.1f} PF, "
            f"{leader['playoff_odds']}% playoff odds)."
        )

    if teams:
        lucky_team = max(teams, key=lambda t: float(t.get("schedule_luck", 0.0)))
        unlucky_team = min(teams, key=lambda t: float(t.get("schedule_luck", 0.0)))
        lines.append(
            f"Luckiest Schedule: {lucky_team['owner']} ({lucky_team['actual_record']}, "
            f"All-Play {lucky_team['all_play_record']}, Luck {lucky_team['schedule_luck']:+.1f})."
        )
        lines.append(
            f"Unluckiest Schedule: {unlucky_team['owner']} ({unlucky_team['actual_record']}, "
            f"All-Play {unlucky_team['all_play_record']}, Luck {unlucky_team['schedule_luck']:+.1f})."
        )

    td = report.get("trade_deadline") or {}
    if report["trades"] and not td.get("is_passed"):
        top_trade = report["trades"][0]
        give_names = " + ".join(p["name"] for p in (top_trade.get("give_players") or [top_trade["give_player"]]))
        get_names = " + ".join(p["name"] for p in (top_trade.get("get_players") or [top_trade["get_player"]]))
        lines.append(
            f"Top Trade Angle: {top_trade['team_a_owner']} sends {give_names} to "
            f"{top_trade['team_b_owner']} for {get_names} (PPG Δ {top_trade['box_score_diff']:+.1f})."
        )

    return {
        "league_name": report["league_name"],
        "week": report["week"],
        "recap_text": "\n".join(lines),
    }