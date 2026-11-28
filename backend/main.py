from itertools import combinations
from typing import Any, Dict, List, Optional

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


@app.get("/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok"}


def generate_trade_suggestions(teams: List[Dict[str, Any]], max_per_team: int = 6) -> List[Dict[str, Any]]:
    suggestions: List[Dict[str, Any]] = []
    skill_positions = {"QB", "RB", "WR", "TE"}

    for team_a in teams:
        a_id = team_a["roster_id"]
        a_owner = team_a["owner"]
        a_players = [
            p for p in team_a.get("players", [])
            if p.get("position") in skill_positions and float(p.get("expected_ppg", 0.0)) > 0
        ]
        a_pool = sorted(a_players, key=lambda p: float(p.get("expected_ppg", 0.0)), reverse=True)[:8]
        team_candidates: List[Dict[str, Any]] = []

        for team_b in teams:
            if team_b["roster_id"] == a_id:
                continue

            b_id = team_b["roster_id"]
            b_owner = team_b["owner"]
            b_players = [
                p for p in team_b.get("players", [])
                if p.get("position") in skill_positions and float(p.get("expected_ppg", 0.0)) > 0
            ]
            b_pool = sorted(b_players, key=lambda p: float(p.get("expected_ppg", 0.0)), reverse=True)[:8]

            # 1-for-1 swaps (favoring higher expected PPG / buy-low xFP)
            for give in a_pool:
                for get in b_pool:
                    if str(give.get("espn_id")) == str(get.get("espn_id")):
                        continue

                    ppg_diff = abs(float(give.get("actual_ppg", 0.0)) - float(get.get("actual_ppg", 0.0)))
                    net_xfp_gain = round(float(get.get("expected_ppg", 0.0)) - float(give.get("expected_ppg", 0.0)), 1)

                    if ppg_diff <= 4.5 and net_xfp_gain >= -0.5:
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
                            "box_score_diff": round(float(get.get("actual_ppg", 0.0)) - float(give.get("actual_ppg", 0.0)), 1),
                            "net_xfp_gain": net_xfp_gain,
                            "same_position": give.get("position") == get.get("position"),
                            "_rank": net_xfp_gain - (ppg_diff * 0.25),
                        })

            # 2-for-1 packages (send 2 starters for 1 higher-xFP stud)
            for g1, g2 in combinations(a_pool[:6], 2):
                give_xfp = float(g1.get("expected_ppg", 0.0)) + float(g2.get("expected_ppg", 0.0))
                give_act = float(g1.get("actual_ppg", 0.0)) + float(g2.get("actual_ppg", 0.0))
                for get in b_pool[:4]:
                    if str(get.get("espn_id")) in {str(g1.get("espn_id")), str(g2.get("espn_id"))}:
                        continue
                    # Account for opening a roster spot (~8.0 xFP/G replacement baseline)
                    adj_get_xfp = float(get.get("expected_ppg", 0.0)) + 8.0
                    adj_get_act = float(get.get("actual_ppg", 0.0)) + 8.0
                    net_xfp_gain = round(adj_get_xfp - give_xfp, 1)
                    ppg_diff = round(adj_get_act - give_act, 1)
                    if float(get.get("expected_ppg", 0.0)) >= max(
                        float(g1.get("expected_ppg", 0.0)),
                        float(g2.get("expected_ppg", 0.0)),
                    ) - 1.0:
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
                            "net_xfp_gain": net_xfp_gain,
                            "same_position": False,
                            "_rank": net_xfp_gain - (abs(ppg_diff) * 0.2),
                        })

            # 1-for-2 packages (send 1 stud for 2 strong xFP contributors)
            for give in a_pool[:4]:
                adj_give_xfp = float(give.get("expected_ppg", 0.0)) + 8.0
                adj_give_act = float(give.get("actual_ppg", 0.0)) + 8.0
                for b1, b2 in combinations(b_pool[:6], 2):
                    if str(give.get("espn_id")) in {str(b1.get("espn_id")), str(b2.get("espn_id"))}:
                        continue
                    get_xfp = float(b1.get("expected_ppg", 0.0)) + float(b2.get("expected_ppg", 0.0))
                    get_act = float(b1.get("actual_ppg", 0.0)) + float(b2.get("actual_ppg", 0.0))
                    net_xfp_gain = round(get_xfp - adj_give_xfp, 1)
                    ppg_diff = round(get_act - adj_give_act, 1)
                    if float(give.get("expected_ppg", 0.0)) >= max(
                        float(b1.get("expected_ppg", 0.0)),
                        float(b2.get("expected_ppg", 0.0)),
                    ) - 1.0:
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
                            "net_xfp_gain": net_xfp_gain,
                            "same_position": False,
                            "_rank": net_xfp_gain - (abs(ppg_diff) * 0.2),
                        })

        team_candidates.sort(key=lambda t: t["_rank"], reverse=True)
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
            item.pop("_rank", None)
            suggestions.append(item)
            kept += 1
            if kept >= max_per_team:
                break

    suggestions.sort(key=lambda t: t["net_xfp_gain"], reverse=True)
    return suggestions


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


def _build_report_from_espn(league_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    members = {m["id"]: m.get("displayName", "Manager") for m in data.get("members", [])}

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
            scores_by_week.setdefault(int(week), []).append((int(home["teamId"]), float(home.get("totalPoints", 0) or 0)))
            scores_by_week.setdefault(int(week), []).append((int(away["teamId"]), float(away.get("totalPoints", 0) or 0)))

    all_play: Dict[int, Dict[str, int]] = {
        int(t["id"]): {"wins": 0, "losses": 0} for t in data.get("teams", [])
    }
    for scores in scores_by_week.values():
        for tid, pts in scores:
            w = sum(1 for other_tid, other_pts in scores if other_tid != tid and pts > other_pts)
            l = sum(1 for other_tid, other_pts in scores if other_tid != tid and pts < other_pts)
            all_play[tid]["wins"] += w
            all_play[tid]["losses"] += l

    teams: List[Dict[str, Any]] = []
    for t in data.get("teams", []):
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

        players_list = roster_df.to_dicts()
        for p in players_list:
            p["espn_id"] = str(p.get("espn_id", ""))

        teams.append({
            "roster_id": tid,
            "owner": owner_label,
            "actual_record": f"{actual_w}-{actual_l}",
            "all_play_record": f"{ap_w}-{ap_l}-0",
            "schedule_luck": round(actual_w - expected_w, 1),
            "players": players_list,
        })

    sorted_teams = sorted(teams, key=lambda x: x["schedule_luck"], reverse=True)
    trades = generate_trade_suggestions(sorted_teams, max_per_team=6)
    status = data.get("status") or {}
    week = int(status.get("currentMatchupPeriod") or status.get("latestScoringPeriod") or 1)

    return {
        "league_name": (data.get("settings") or {}).get("name") or f"ESPN League {league_id}",
        "week": week,
        "season": "2026",
        "teams": sorted_teams,
        "trades": trades,
    }


@app.get("/api/espn/{league_id}")
async def analyze_espn_league(
    league_id: str,
    espn_s2: Optional[str] = Query(default=None),
    swid: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    data = await _fetch_espn_data(league_id=league_id, espn_s2=espn_s2, swid=swid)
    return _build_report_from_espn(league_id=league_id, data=data)


@app.post("/api/espn/{league_id}/recap")
async def generate_espn_recap(
    league_id: str,
    espn_s2: Optional[str] = Query(default=None),
    swid: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    data = await _fetch_espn_data(league_id=league_id, espn_s2=espn_s2, swid=swid)
    report = _build_report_from_espn(league_id=league_id, data=data)
    teams = report["teams"]

    lines: List[str] = [
        f"{report['league_name']} — Week {report['week']} ({report['season']}) Recap",
        "",
    ]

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

        all_players = [(t["owner"], p) for t in teams for p in t.get("players", [])]
        if all_players:
            buy_low = min(all_players, key=lambda item: float(item[1].get("luck_delta_ppg", 0.0)))
            sell_high = max(all_players, key=lambda item: float(item[1].get("luck_delta_ppg", 0.0)))
            lines.append(
                f"Buy-Low Usage Watch: {buy_low[1]['name']} ({buy_low[0]}) at "
                f"{float(buy_low[1]['luck_delta_ppg']):+.1f} Luck/G ({buy_low[1]['actual_ppg']} PPG vs "
                f"{buy_low[1]['expected_ppg']} xFP/G)."
            )
            lines.append(
                f"Sell-High Watch: {sell_high[1]['name']} ({sell_high[0]}) at "
                f"{float(sell_high[1]['luck_delta_ppg']):+.1f} Luck/G ({sell_high[1]['actual_ppg']} PPG vs "
                f"{sell_high[1]['expected_ppg']} xFP/G)."
            )

    if report["trades"]:
        top_trade = report["trades"][0]
        give_names = " + ".join(p["name"] for p in (top_trade.get("give_players") or [top_trade["give_player"]]))
        get_names = " + ".join(p["name"] for p in (top_trade.get("get_players") or [top_trade["get_player"]]))
        lines.append(
            f"Top Trade Angle: {top_trade['team_a_owner']} sends {give_names} to "
            f"{top_trade['team_b_owner']} for {get_names} ({top_trade['net_xfp_gain']:+.1f} xFP/G)."
        )

    return {
        "league_name": report["league_name"],
        "week": report["week"],
        "recap_text": "\n".join(lines),
    }