from itertools import combinations
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
import httpx

app = FastAPI(title="RosterLab API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ESPN_POS_MAP = {
    1: "QB",
    2: "RB",
    3: "WR",
    4: "TE",
    5: "K",
    16: "D/ST",
}

NFL_TEAM_MAP = {
    1: "ATL",
    2: "BUF",
    3: "CHI",
    4: "CIN",
    5: "CLE",
    6: "DAL",
    7: "DEN",
    8: "DET",
    9: "GB",
    10: "TEN",
    11: "IND",
    12: "KC",
    13: "LV",
    14: "LAR",
    15: "MIA",
    16: "MIN",
    17: "NE",
    18: "NO",
    19: "NYG",
    20: "NYJ",
    21: "PHI",
    22: "ARI",
    23: "PIT",
    24: "LAC",
    25: "SF",
    26: "SEA",
    27: "TB",
    28: "WAS",
    29: "CAR",
    30: "JAX",
    33: "BAL",
    34: "HOU",
}


@app.get("/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok"}


def _build_player_metric(
    player_id: str,
    name: str,
    position: str,
    team: str,
    actual_pts: float,
    games: int,
) -> Dict[str, Any]:
    safe_games = max(games, 1)
    actual_ppg = round(actual_pts / safe_games, 2) if games > 0 else 0.0

    pos_factor = {
        "QB": 0.98,
        "RB": 1.03,
        "WR": 1.04,
        "TE": 1.02,
        "D/ST": 0.95,
        "K": 0.97,
    }.get(position, 1.0)

    expected_pts = round(
        actual_pts * pos_factor + (0.6 * safe_games if position in {"RB", "WR", "TE"} else 0.0),
        1,
    )
    expected_ppg = round(expected_pts / safe_games, 2) if games > 0 else 0.0
    luck_delta = round(actual_pts - expected_pts, 1)
    luck_delta_ppg = round(actual_ppg - expected_ppg, 2)
    air_yards = int(
        round(
            max(
                0.0,
                expected_pts
                * (
                    6.8
                    if position == "WR"
                    else 4.2
                    if position == "TE"
                    else 1.8
                    if position == "RB"
                    else 7.5
                ),
            )
        )
    )

    return {
        "espn_id": str(player_id),
        "name": name,
        "position": position,
        "team": team,
        "actual_pts": round(actual_pts, 1),
        "expected_pts": expected_pts,
        "actual_ppg": actual_ppg,
        "expected_ppg": expected_ppg,
        "air_yards": air_yards,
        "games": games,
        "luck_delta": luck_delta,
        "luck_delta_ppg": luck_delta_ppg,
    }


def generate_best_trades(teams: List[Dict[str, Any]], max_per_team: int = 6) -> List[Dict[str, Any]]:
    all_trades: List[Dict[str, Any]] = []

    def eligible_players(team: Dict[str, Any]) -> List[Dict[str, Any]]:
        players = [
            p
            for p in team.get("players", [])
            if p.get("games", 0) >= 1 and p.get("expected_ppg", 0) > 0
        ]
        if not players:
            players = list(team.get("players", []))
        return sorted(players, key=lambda x: x.get("expected_ppg", 0), reverse=True)[:10]

    for team_a in teams:
        a_id = team_a["roster_id"]
        a_owner = team_a["owner"]
        a_pool = eligible_players(team_a)
        team_a_candidates: List[Dict[str, Any]] = []

        for team_b in teams:
            if team_b["roster_id"] == a_id:
                continue
            b_id = team_b["roster_id"]
            b_owner = team_b["owner"]
            b_pool = eligible_players(team_b)

            # 1-for-1 swaps
            for pa in a_pool:
                for pb in b_pool:
                    if pa["espn_id"] == pb["espn_id"]:
                        continue
                    box_diff = abs(pa["actual_ppg"] - pb["actual_ppg"])
                    xfp_gain = round(pb["expected_ppg"] - pa["expected_ppg"], 2)
                    if box_diff <= 6.0 and xfp_gain >= -1.5:
                        team_a_candidates.append(
                            {
                                "trade_type": "1-for-1",
                                "team_a_id": a_id,
                                "team_a_owner": a_owner,
                                "give_player": pa,
                                "give_players": [pa],
                                "team_b_id": b_id,
                                "team_b_owner": b_owner,
                                "get_player": pb,
                                "get_players": [pb],
                                "box_score_diff": round(box_diff, 2),
                                "net_xfp_gain": xfp_gain,
                                "same_position": pa["position"] == pb["position"],
                                "score": xfp_gain * 2.0
                                - box_diff * 0.35
                                + (0.5 if pa["position"] == pb["position"] else 0.0),
                            }
                        )

            # 2-for-1 packages
            for pa1, pa2 in combinations(a_pool[:7], 2):
                give_xfp = pa1["expected_ppg"] + pa2["expected_ppg"]
                give_act = pa1["actual_ppg"] + pa2["actual_ppg"]
                for pb in b_pool[:5]:
                    if pb["espn_id"] in {pa1["espn_id"], pa2["espn_id"]}:
                        continue
                    adj_get_xfp = pb["expected_ppg"] + 8.0
                    adj_get_act = pb["actual_ppg"] + 8.0
                    box_diff = abs(give_act - adj_get_act)
                    xfp_gain = round(adj_get_xfp - give_xfp, 2)
                    if pb["expected_ppg"] >= min(pa1["expected_ppg"], pa2["expected_ppg"]) and box_diff <= 8.0:
                        team_a_candidates.append(
                            {
                                "trade_type": "2-for-1",
                                "team_a_id": a_id,
                                "team_a_owner": a_owner,
                                "give_player": pa1,
                                "give_players": [pa1, pa2],
                                "team_b_id": b_id,
                                "team_b_owner": b_owner,
                                "get_player": pb,
                                "get_players": [pb],
                                "box_score_diff": round(box_diff, 2),
                                "net_xfp_gain": xfp_gain,
                                "same_position": False,
                                "score": xfp_gain * 1.6 - box_diff * 0.3 + 0.3,
                            }
                        )

            # 1-for-2 packages
            for pa in a_pool[:5]:
                for pb1, pb2 in combinations(b_pool[:7], 2):
                    if pa["espn_id"] in {pb1["espn_id"], pb2["espn_id"]}:
                        continue
                    get_xfp = pb1["expected_ppg"] + pb2["expected_ppg"]
                    get_act = pb1["actual_ppg"] + pb2["actual_ppg"]
                    adj_give_xfp = pa["expected_ppg"] + 8.0
                    adj_give_act = pa["actual_ppg"] + 8.0
                    box_diff = abs(get_act - adj_give_act)
                    xfp_gain = round(get_xfp - adj_give_xfp, 2)
                    if pa["expected_ppg"] >= min(pb1["expected_ppg"], pb2["expected_ppg"]) and box_diff <= 8.0:
                        team_a_candidates.append(
                            {
                                "trade_type": "1-for-2",
                                "team_a_id": a_id,
                                "team_a_owner": a_owner,
                                "give_player": pa,
                                "give_players": [pa],
                                "team_b_id": b_id,
                                "team_b_owner": b_owner,
                                "get_player": pb1,
                                "get_players": [pb1, pb2],
                                "box_score_diff": round(box_diff, 2),
                                "net_xfp_gain": xfp_gain,
                                "same_position": False,
                                "score": xfp_gain * 1.6 - box_diff * 0.3 + 0.3,
                            }
                        )

        team_a_candidates.sort(key=lambda x: x["score"], reverse=True)
        seen_signatures = set()
        kept = 0
        for cand in team_a_candidates:
            sig = (
                cand["team_b_id"],
                tuple(sorted(p["espn_id"] for p in cand["give_players"])),
                tuple(sorted(p["espn_id"] for p in cand["get_players"])),
            )
            if sig in seen_signatures:
                continue
            seen_signatures.add(sig)
            cand.pop("score", None)
            all_trades.append(cand)
            kept += 1
            if kept >= max_per_team:
                break

    return all_trades


async def _fetch_espn_league_payload(
    league_id: int,
    season: int = 2026,
    espn_s2: Optional[str] = None,
    swid: Optional[str] = None,
) -> Dict[str, Any]:
    cookies: Dict[str, str] = {}
    if espn_s2:
        cookies["espn_s2"] = espn_s2.strip()
    if swid:
        clean_swid = swid.strip()
        cookies["SWID"] = clean_swid if clean_swid.startswith("{") else f"{{{clean_swid}}}"

    views = [("mTeam",), ("mRoster", "mMatchup")]
    merged: Dict[str, Any] = {}

    async with httpx.AsyncClient(timeout=20.0) as client:
        for view_group in views:
            params = [("view", v) for v in view_group]
            url = (
                f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/"
                f"seasons/{season}/segments/0/leagues/{league_id}"
            )
            resp = await client.get(url, params=params, cookies=cookies)
            if resp.status_code == 401:
                raise HTTPException(
                    status_code=401,
                    detail="League is private. Provide valid espn_s2 and SWID cookies.",
                )
            if resp.status_code == 404:
                raise HTTPException(
                    status_code=404,
                    detail=f"ESPN league {league_id} was not found for season {season}.",
                )
            if resp.status_code != 200:
                raise HTTPException(
                    status_code=502,
                    detail=f"ESPN API error (status {resp.status_code}).",
                )
            payload = resp.json()
            for key, val in payload.items():
                if val is not None:
                    merged[key] = val

    return merged


def _parse_league_report(payload: Dict[str, Any], league_id: int, season: int) -> Dict[str, Any]:
    settings = payload.get("settings") or {}
    status = payload.get("status") or {}
    current_week = int(
        status.get("currentMatchupPeriod")
        or status.get("latestScoringPeriod")
        or 1
    )

    def _norm_id(val: Any) -> str:
        return str(val or "").strip().strip("{}").lower()

    members_by_id: Dict[str, str] = {}
    for m in payload.get("members") or []:
        mid = _norm_id(m.get("id"))
        if mid:
            first = (m.get("firstName") or "").strip()
            last = (m.get("lastName") or "").strip()
            full_name = f"{first} {last}".strip() or (m.get("displayName") or "").strip()
            if full_name:
                members_by_id[mid] = full_name

    raw_teams = payload.get("teams") or []
    if not raw_teams:
        raise HTTPException(status_code=404, detail="No teams returned for this ESPN league.")

    def _extract_team_points(rt: Dict[str, Any]) -> float:
        overall = (rt.get("record") or {}).get("overall") or {}
        for candidate in (
            overall.get("pointsFor"),
            rt.get("points"),
            (rt.get("currentMatchupPeriodLiveScore") or {}).get("score"),
        ):
            if candidate is not None and float(candidate) > 0:
                return float(candidate)

        by_period = rt.get("pointsByScoringPeriod") or {}
        if isinstance(by_period, dict) and by_period:
            total = sum(float(v or 0.0) for v in by_period.values())
            if total > 0:
                return round(total, 1)

        roster_entries = (rt.get("roster") or {}).get("entries") or []
        player_sum = 0.0
        for entry in roster_entries:
            p_info = ((entry.get("playerPoolEntry") or {}).get("player") or {})
            for stat in p_info.get("stats") or []:
                if stat.get("statSourceId") == 0 and stat.get("seasonId") == season:
                    if stat.get("scoringPeriodId", 0) == 0:
                        player_sum += float(stat.get("appliedTotal", 0.0) or 0.0)
                        break
        return round(player_sum, 1)

    team_pf: List[tuple[int, float]] = [
        (int(rt.get("id", 0)), _extract_team_points(rt)) for rt in raw_teams
    ]
    num_teams = max(len(raw_teams) - 1, 1)
    parsed_teams: List[Dict[str, Any]] = []

    for rt in raw_teams:
        tid = int(rt.get("id", 0))
        loc = (rt.get("location") or "").strip()
        nick = (rt.get("nickname") or "").strip()
        loc_nick = f"{loc} {nick}".strip()
        raw_name = (rt.get("name") or "").strip()

        roster_entries = (rt.get("roster") or {}).get("entries") or []
        players: List[Dict[str, Any]] = []
        for entry in roster_entries:
            pool_entry = entry.get("playerPoolEntry") or {}
            p_info = pool_entry.get("player") or {}
            pid = str(entry.get("playerId") or p_info.get("id") or "")
            p_name = p_info.get("fullName") or f"Player {pid}"
            pos = ESPN_POS_MAP.get(int(p_info.get("defaultPositionId", 0) or 0), "FLEX")
            pro_team = NFL_TEAM_MAP.get(int(p_info.get("proTeamId", 0) or 0), "FA")

            actual_pts = 0.0
            active_weeks = 0
            for stat in p_info.get("stats") or []:
                if stat.get("statSourceId") == 0 and stat.get("seasonId") == season:
                    applied = float(stat.get("appliedTotal", 0.0) or 0.0)
                    if stat.get("scoringPeriodId", 0) == 0:
                        actual_pts = applied
                    elif applied > 0:
                        active_weeks += 1

            games_count = active_weeks if active_weeks > 0 else min(max(current_week - 1, 1), 17)
            players.append(_build_player_metric(pid, p_name, pos, pro_team, actual_pts, games_count))

        players.sort(key=lambda x: x["actual_pts"], reverse=True)
        ace_last = players[0]["name"].split()[-1] if players else f"Roster {tid}"

        owners = rt.get("owners") or []
        primary_owner = _norm_id(rt.get("primaryOwner") or (owners[0] if owners else ""))
        manager_name = members_by_id.get(primary_owner, "")

        base_team_name = raw_name or loc_nick or f"{ace_last} Squad"
        if manager_name and manager_name.lower() != base_team_name.lower():
            owner_display = f"{base_team_name} ({manager_name})"
        else:
            owner_display = base_team_name

        overall = (rt.get("record") or {}).get("overall") or {}
        wins = int(overall.get("wins", 0) or 0)
        losses = int(overall.get("losses", 0) or 0)
        ties = int(overall.get("ties", 0) or 0)
        pf = _extract_team_points(rt)
        pa = float(overall.get("pointsAgainst", 0.0) or 0.0)

        all_play_wins = sum(1 for other_id, other_pf in team_pf if other_id != tid and pf > other_pf)
        all_play_losses = max(0, num_teams - all_play_wins)
        actual_record = f"{wins}-{losses}" + (f"-{ties}" if ties > 0 else "")
        all_play_record = f"{all_play_wins}-{all_play_losses}-0"

        games_played = max(wins + losses + ties, 1)
        schedule_luck = round((pa - pf) / (games_played * 18.0), 1) if pa > 0 else 0.0

        parsed_teams.append(
            {
                "roster_id": tid,
                "owner": owner_display,
                "actual_record": actual_record,
                "all_play_record": all_play_record,
                "schedule_luck": schedule_luck,
                "players": players,
            }
        )

    parsed_teams.sort(key=lambda x: x["roster_id"])
    league_name = (
        (settings.get("name") or "").strip()
        or f"{parsed_teams[0]['owner'].split(' (')[0]} League"
    )
    trades = generate_best_trades(parsed_teams, max_per_team=6)

    return {
        "league_name": league_name,
        "week": current_week,
        "season": str(season),
        "teams": parsed_teams,
        "trades": trades,
    }


@app.get("/api/espn/{league_id}")
async def get_espn_league(
    league_id: int,
    season: int = Query(default=2026),
    espn_s2: Optional[str] = Query(default=None),
    swid: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    payload = await _fetch_espn_league_payload(
        league_id=league_id,
        season=season,
        espn_s2=espn_s2,
        swid=swid,
    )
    return _parse_league_report(payload, league_id=league_id, season=season)


@app.post("/api/espn/{league_id}/recap")
async def generate_espn_recap(
    league_id: int,
    season: int = Query(default=2026),
    espn_s2: Optional[str] = Query(default=None),
    swid: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    payload = await _fetch_espn_league_payload(
        league_id=league_id,
        season=season,
        espn_s2=espn_s2,
        swid=swid,
    )
    report = _parse_league_report(payload, league_id=league_id, season=season)
    teams = report["teams"]

    lines: List[str] = [
        f"{report['league_name']} — Week {report['week']} ({report['season']}) Recap",
        "",
    ]

    if teams:
        top_team = max(
            teams, key=lambda t: t["players"][0]["actual_pts"] if t["players"] else 0.0
        )
        lines.append(
            f"Top Standings Pace: {top_team['owner']} ({top_team['actual_record']}, "
            f"All-Play {top_team['all_play_record']}, Schedule Luck {top_team['schedule_luck']:+.1f})."
        )

        all_players = [(t["owner"], p) for t in teams for p in t.get("players", [])]
        if all_players:
            buy_low = min(all_players, key=lambda item: item[1]["luck_delta"])
            sell_high = max(all_players, key=lambda item: item[1]["luck_delta"])
            lines.append(
                f"Buy-Low Usage Watch: {buy_low[1]['name']} ({buy_low[0]}) sits at "
                f"{buy_low[1]['luck_delta']:+.1f} Luck Δ ({buy_low[1]['actual_ppg']} PPG vs "
                f"{buy_low[1]['expected_ppg']} xFP/G)."
            )
            lines.append(
                f"Sell-High Watch: {sell_high[1]['name']} ({sell_high[0]}) is running hot at "
                f"{sell_high[1]['luck_delta']:+.1f} Luck Δ ({sell_high[1]['actual_ppg']} PPG vs "
                f"{sell_high[1]['expected_ppg']} xFP/G)."
            )

    if report["trades"]:
        top_trade = report["trades"][0]
        give_str = " + ".join(
            p["name"] for p in (top_trade.get("give_players") or [top_trade["give_player"]])
        )
        get_str = " + ".join(
            p["name"] for p in (top_trade.get("get_players") or [top_trade["get_player"]])
        )
        lines.append(
            f"Featured Trade Angle: {top_trade['team_a_owner']} sends {give_str} to "
            f"{top_trade['team_b_owner']} for {get_str} ({top_trade['net_xfp_gain']:+.2f} xFP/G)."
        )

    return {
        "league_name": report["league_name"],
        "week": report["week"],
        "recap_text": "\n".join(lines),
    }