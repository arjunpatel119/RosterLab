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
CACHE_TTL_SECONDS = 3 * 60 * 60  # Refresh at most once every 3 hours per FantasyCalc terms
_FC_CACHE: Dict[Tuple[bool, str, int, float], Tuple[float, Dict[str, Any]]] = {}

# Load & cache 2026 nflverse ID crosswalk + Expected Fantasy Points
ID_MAP = nfl.load_ff_playerids().select(["espn_id", "gsis_id", "name", "position", "team"])
OPP_DATA = nfl.load_ff_opportunity(seasons=[2026])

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


def _normalize_name(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode("ascii")
    cleaned = re.sub(r"[^a-z0-9 ]+", "", ascii_name.lower())
    cleaned = re.sub(r"\b(jr|sr|ii|iii|iv|v)\b", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


@app.get("/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok"}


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
    """
    RosterLab custom algorithm combining FantasyCalc market trade value (0-10000+ scale),
    actual PPG output, and recent 30-day market momentum.
    """
    fc_val = float(player.get("fc_value", 0.0))
    actual_ppg = float(player.get("actual_ppg", 0.0))
    trend_30 = float(player.get("trend_30d", 0.0))
    return round(fc_val + (actual_ppg * 65.0) + (trend_30 * 0.25), 1)


def generate_fantasycalc_trades(teams: List[Dict[str, Any]], max_per_team: int = 6) -> List[Dict[str, Any]]:
    """
    Generates balanced 1-for-1, 2-for-1, and 1-for-2 trade suggestions using
    FantasyCalc trade values + RosterLab composite valuation and actual PPG.
    """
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

            # 1) Fair 1-for-1 swaps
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

            # 2) Fair 2-for-1 packages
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

            # 3) Fair 1-for-2 packages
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
            "total_value": total_value,
            "rosterlab_score": round(rosterlab_score, 1),
            "avg_ppg": round(total_ppg, 1),
            "pos_values": pos_totals,
            "pos_ranks": {"QB": 1, "RB": 1, "WR": 1, "TE": 1},
        })

    # Compute rank (1 = highest) for each position across the league
    for pos in ("QB", "RB", "WR", "TE"):
        ordered = sorted(raw_rows, key=lambda r: r["pos_values"][pos], reverse=True)
        for idx, row in enumerate(ordered, start=1):
            row["pos_ranks"][pos] = idx

    raw_rows.sort(key=lambda r: r["rosterlab_score"], reverse=True)
    for rank_idx, row in enumerate(raw_rows, start=1):
        row["power_rank"] = rank_idx

    return raw_rows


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

    scoring_items = ((data.get("settings") or {}).get("scoringSettings") or {}).get("scoringItems") or []
    ppr = 1.0
    for item in scoring_items:
        if item.get("statId") == 53:
            ppr = float(item.get("points", 1.0) or 1.0)
            break

    fc_bundle = await _get_fantasycalc_bundle(
        num_teams=len(raw_teams) or 10,
        ppr=ppr if ppr in {0.0, 0.5, 1.0} else 1.0,
        num_qbs="1",
        is_dynasty=is_dynasty,
    )
    fc_lookup = fc_bundle["lookup"]

    scores_by_week: Dict[int, List[tuple[int, float]]] = {}
    for m in data.get("schedule", []):
        week = m.get("matchupPeriodId")
        home, away = m.get("home"), m.get("away")
        if (
            week is not None
            and home
            and away
            and (float(home.get("totalPoints", 0) or 0) > 0 or float(away.get("totalPoints", 0) or 0) > 0)
        ):
            scores_by_week.setdefault(int(week), []).append(
                (int(home["teamId"]), float(home.get("totalPoints", 0) or 0))
            )
            scores_by_week.setdefault(int(week), []).append(
                (int(away["teamId"]), float(away.get("totalPoints", 0) or 0))
            )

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
        owner_id = (t.get("owners") or [None])[0]
        team_name = (t.get("name") or f"{t.get('location', '')} {t.get('nickname', '')}").strip()
        owner_label = (
            f"{team_name} ({members.get(owner_id, 'Owner')})"
            if team_name
            else members.get(owner_id, f"Team {tid}")
        )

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
        ap_w = all_play[tid]["wins"]
        ap_l = all_play[tid]["losses"]
        expected_w = (
            round((ap_w / (ap_w + ap_l)) * (actual_w + actual_l), 1)
            if (ap_w + ap_l) > 0
            else 0.0
        )

        players_list = [
            _attach_fc_value({**p, "espn_id": str(p.get("espn_id", ""))}, fc_lookup)
            for p in roster_df.to_dicts()
        ]
        for p in players_list:
            p["rosterlab_score"] = _compute_rosterlab_composite(p)

        teams.append({
            "roster_id": tid,
            "owner": owner_label,
            "actual_record": f"{actual_w}-{actual_l}",
            "all_play_record": f"{ap_w}-{ap_l}-0",
            "schedule_luck": round(actual_w - expected_w, 1),
            "players": players_list,
        })

    sorted_teams = sorted(teams, key=lambda x: x["schedule_luck"], reverse=True)
    trades = generate_fantasycalc_trades(sorted_teams, max_per_team=6)
    power_rankings = _build_power_rankings(sorted_teams)
    status = data.get("status") or {}
    week = int(status.get("currentMatchupPeriod") or status.get("latestScoringPeriod") or 1)

    return {
        "league_name": (data.get("settings") or {}).get("name") or f"ESPN League {league_id}",
        "week": week,
        "season": "2026",
        "is_dynasty": is_dynasty,
        "teams": sorted_teams,
        "power_rankings": power_rankings,
        "market_players": fc_bundle["market_players"],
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

    if report.get("power_rankings"):
        top_pr = report["power_rankings"][0]
        lines.append(
            f"#1 Power Ranked Roster: {top_pr['owner']} ({top_pr['total_value']:.0f} FC Value, "
            f"{top_pr['avg_ppg']:.1f} combined PPG, {top_pr['actual_record']})."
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

    if report["trades"]:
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