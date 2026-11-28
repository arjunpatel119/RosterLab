from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import requests
import polars as pl
import nflreadpy as nfl

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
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

def generate_trade_suggestions(teams: list[dict], max_trades: int = 12) -> list[dict]:
    suggestions = []
    skill_positions = {"QB", "RB", "WR", "TE"}

    for team_a in teams:
        sell_highs = [
            p for p in team_a["players"]
            if p["position"] in skill_positions
            and p["luck_delta_ppg"] >= 1.2
            and p["actual_ppg"] >= 9.0
        ]

        for team_b in teams:
            if team_a["roster_id"] == team_b["roster_id"]:
                continue

            buy_lows = [
                p for p in team_b["players"]
                if p["position"] in skill_positions
                and p["luck_delta_ppg"] <= -1.2
                and p["expected_ppg"] >= 10.0
            ]

            for give in sell_highs:
                for get in buy_lows:
                    if give["espn_id"] == get["espn_id"]:
                        continue

                    ppg_diff = abs(give["actual_ppg"] - get["actual_ppg"])
                    net_xfp_gain = round(get["expected_ppg"] - give["expected_ppg"], 1)

                    if ppg_diff <= 3.0 and net_xfp_gain >= 2.0:
                        suggestions.append({
                            "team_a_id": team_a["roster_id"],
                            "team_a_owner": team_a["owner"],
                            "give_player": give,
                            "team_b_id": team_b["roster_id"],
                            "team_b_owner": team_b["owner"],
                            "get_player": get,
                            "box_score_diff": round(get["actual_ppg"] - give["actual_ppg"], 1),
                            "net_xfp_gain": net_xfp_gain,
                            "same_position": give["position"] == get["position"],
                        })

    suggestions.sort(key=lambda t: t["net_xfp_gain"], reverse=True)
    return suggestions[:max_trades]

@app.get("/api/espn/{league_id}")
def analyze_espn_league(league_id: str, espn_s2: str | None = None, swid: str | None = None):
    url = f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/{league_id}"
    params = [("view", "mSettings"), ("view", "mTeam"), ("view", "mRoster"), ("view", "mMatchup")]
    cookies = {"espn_s2": espn_s2, "SWID": swid} if (espn_s2 and swid) else None
    headers = {"User-Agent": "Mozilla/5.0"}

    res = requests.get(url, params=params, cookies=cookies, headers=headers)
    if res.status_code == 401:
        raise HTTPException(
            status_code=401,
            detail="Private ESPN league: make it Public in ESPN settings or enter espn_s2 & SWID."
        )
    if res.status_code != 200:
        raise HTTPException(status_code=404, detail="ESPN league not found")

    data = res.json()
    members = {m["id"]: m.get("displayName", "Manager") for m in data.get("members", [])}

    scores_by_week: dict[int, list[tuple[int, float]]] = {}
    for m in data.get("schedule", []):
        week = m.get("matchupPeriodId")
        home, away = m.get("home"), m.get("away")
        if home and away and (home.get("totalPoints", 0) > 0 or away.get("totalPoints", 0) > 0):
            scores_by_week.setdefault(week, []).append((home["teamId"], home["totalPoints"]))
            scores_by_week.setdefault(week, []).append((away["teamId"], away["totalPoints"]))

    all_play = {t["id"]: {"wins": 0, "losses": 0} for t in data.get("teams", [])}
    for scores in scores_by_week.values():
        for tid, pts in scores:
            w = sum(1 for other_tid, other_pts in scores if other_tid != tid and pts > other_pts)
            l = sum(1 for other_tid, other_pts in scores if other_tid != tid and pts < other_pts)
            all_play[tid]["wins"] += w
            all_play[tid]["losses"] += l

    teams = []
    for t in data.get("teams", []):
        tid = t["id"]
        owner_id = (t.get("owners") or [None])[0]
        team_name = t.get("name") or f"{t.get('location', '')} {t.get('nickname', '')}".strip()
        owner_label = f"{team_name} ({members.get(owner_id, 'Owner')})" if team_name else members.get(owner_id, f"Team {tid}")

        espn_player_ids = [
            str(entry["playerId"])
            for entry in t.get("roster", {}).get("entries", [])
        ]

        roster_df = (
            ENRICHED_PLAYERS
            .filter(pl.col("espn_id").cast(pl.Utf8).is_in(espn_player_ids))
            .sort("luck_delta")
        )

        record = t.get("record", {}).get("overall", {})
        actual_w, actual_l = record.get("wins", 0), record.get("losses", 0)
        ap_w, ap_l = all_play[tid]["wins"], all_play[tid]["losses"]
        expected_w = round((ap_w / (ap_w + ap_l)) * (actual_w + actual_l), 1) if (ap_w + ap_l) > 0 else 0

        teams.append({
            "roster_id": tid,
            "owner": owner_label,
            "actual_record": f"{actual_w}-{actual_l}",
            "all_play_record": f"{ap_w}-{ap_l}",
            "schedule_luck": round(actual_w - expected_w, 1),
            "players": roster_df.to_dicts(),
        })

    sorted_teams = sorted(teams, key=lambda x: x["schedule_luck"], reverse=True)
    trades = generate_trade_suggestions(sorted_teams)

    return {
        "league_name": data.get("settings", {}).get("name", f"ESPN League {league_id}"),
        "season": "2026",
        "teams": sorted_teams,
        "trades": trades,
    }
@app.post("/api/espn/{league_id}/recap")
def generate_weekly_recap(league_id: str, espn_s2: str | None = None, swid: str | None = None):
    report = analyze_espn_league(league_id=league_id, espn_s2=espn_s2, swid=swid)
    teams = report["teams"]
    league_name = report["league_name"]

    url = f"https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/2026/segments/0/leagues/{league_id}"
    params = [("view", "mMatchup"), ("view", "mTeam")]
    cookies = {"espn_s2": espn_s2, "SWID": swid} if (espn_s2 and swid) else None
    headers = {"User-Agent": "Mozilla/5.0"}

    res = requests.get(url, params=params, cookies=cookies, headers=headers)
    if res.status_code != 200:
        raise HTTPException(status_code=404, detail="Could not load ESPN matchups for recap")

    raw = res.json()
    team_names = {t["roster_id"]: t["owner"] for t in teams}

    # Find latest completed week with recorded points
    completed_by_week: dict[int, list[dict]] = {}
    for m in raw.get("schedule", []):
        week = m.get("matchupPeriodId")
        home, away = m.get("home"), m.get("away")
        if week and home and away:
            h_pts = round(float(home.get("totalPoints", 0) or 0), 1)
            a_pts = round(float(away.get("totalPoints", 0) or 0), 1)
            if h_pts > 0 or a_pts > 0:
                h_id, a_id = home["teamId"], away["teamId"]
                winner_id = h_id if h_pts > a_pts else (a_id if a_pts > h_pts else None)
                completed_by_week.setdefault(week, []).append({
                    "home_id": h_id,
                    "home_owner": team_names.get(h_id, f"Team {h_id}"),
                    "home_pts": h_pts,
                    "away_id": a_id,
                    "away_owner": team_names.get(a_id, f"Team {a_id}"),
                    "away_pts": a_pts,
                    "winner_id": winner_id,
                })

    latest_week = max(completed_by_week.keys()) if completed_by_week else None
    latest_matchups = completed_by_week.get(latest_week, []) if latest_week else []

    all_players = [
        {**p, "owner": t["owner"]}
        for t in teams
        for p in t["players"]
    ]

    fraud_team = max(teams, key=lambda t: t["schedule_luck"]) if teams else None
    cursed_team = min(teams, key=lambda t: t["schedule_luck"]) if teams else None
    biggest_buy_low = min(all_players, key=lambda p: p["luck_delta"]) if all_players else None
    biggest_sell_high = max(all_players, key=lambda p: p["luck_delta"]) if all_players else None

    lines = [f"📊 {league_name} — Week {latest_week or '?'} Recap & Luck Report"]

    if latest_matchups:
        lines.append("\n🏈 Matchup Scores:")
        for g in latest_matchups:
            if g["winner_id"] == g["home_id"]:
                lines.append(f"• {g['home_owner']} ({g['home_pts']}) def. {g['away_owner']} ({g['away_pts']})")
            elif g["winner_id"] == g["away_id"]:
                lines.append(f"• {g['away_owner']} ({g['away_pts']}) def. {g['home_owner']} ({g['home_pts']})")
            else:
                lines.append(f"• {g['home_owner']} ({g['home_pts']}) tied {g['away_owner']} ({g['away_pts']})")

    lines.append("\n🍀 Schedule & Usage Takeaways:")
    if fraud_team:
        sign = "+" if fraud_team["schedule_luck"] > 0 else ""
        lines.append(
            f"• Luckiest Record: {fraud_team['owner']} ({fraud_team['actual_record']} actual vs. "
            f"{fraud_team['all_play_record']} All-Play, {sign}{fraud_team['schedule_luck']} luck W)"
        )
    if cursed_team:
        sign = "+" if cursed_team["schedule_luck"] > 0 else ""
        lines.append(
            f"• Most Cursed: {cursed_team['owner']} ({cursed_team['actual_record']} actual vs. "
            f"{cursed_team['all_play_record']} All-Play, {sign}{cursed_team['schedule_luck']} luck W)"
        )
    if biggest_buy_low:
        lines.append(
            f"• Top Buy-Low: {biggest_buy_low['name']} ({biggest_buy_low['owner']}) — "
            f"{biggest_buy_low['actual_pts']} pts vs. {biggest_buy_low['expected_pts']} xFP ({biggest_buy_low['luck_delta']} delta)"
        )
    if biggest_sell_high:
        sign = "+" if biggest_sell_high["luck_delta"] > 0 else ""
        lines.append(
            f"• Top Sell-High: {biggest_sell_high['name']} ({biggest_sell_high['owner']}) — "
            f"{biggest_sell_high['actual_pts']} pts vs. {biggest_sell_high['expected_pts']} xFP ({sign}{biggest_sell_high['luck_delta']} delta)"
        )

    return {
        "league_name": league_name,
        "week": latest_week,
        "matchups": latest_matchups,
        "recap_text": "\n".join(lines),
    }