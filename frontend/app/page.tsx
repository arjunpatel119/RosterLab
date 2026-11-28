"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

interface Player {
  espn_id: string;
  name: string;
  position: string;
  team: string;
  actual_pts: number;
  expected_pts: number;
  actual_ppg: number;
  expected_ppg: number;
  air_yards: number;
  games: number;
  luck_delta: number;
  luck_delta_ppg: number;
  fc_value?: number;
  overall_rank?: number | null;
  position_rank?: number | null;
  trend_30d?: number;
  rosterlab_score?: number;
}

interface TradeSuggestion {
  trade_type?: "1-for-1" | "2-for-1" | "1-for-2" | string;
  team_a_id: number;
  team_a_owner: string;
  give_player: Player;
  give_players?: Player[];
  team_b_id: number;
  team_b_owner: string;
  get_player: Player;
  get_players?: Player[];
  box_score_diff: number;
  net_xfp_gain: number;
  value_diff?: number;
  composite_diff?: number;
  same_position: boolean;
}

interface Team {
  roster_id: number;
  owner: string;
  actual_record: string;
  all_play_record: string;
  schedule_luck: number;
  players: Player[];
}

interface PowerRankingRow {
  power_rank: number;
  roster_id: number;
  owner: string;
  actual_record: string;
  all_play_record: string;
  schedule_luck: number;
  total_value: number;
  rosterlab_score: number;
  avg_ppg: number;
  pos_values: Record<"QB" | "RB" | "WR" | "TE", number>;
  pos_ranks: Record<"QB" | "RB" | "WR" | "TE", number>;
}

interface LeagueReport {
  league_name: string;
  week: number;
  season: string;
  is_dynasty?: boolean;
  teams: Team[];
  power_rankings?: PowerRankingRow[];
  market_players?: Player[];
  trades: TradeSuggestion[];
}

interface WeeklyRecap {
  league_name: string;
  week: number | null;
  recap_text: string;
}

function formatPlayerList(players: Player[]): string {
  return players.map((p) => `${p.name} (${p.position})`).join(" + ");
}

function scorePlayer(p: Player): number {
  const fc = Number(p.fc_value || 0);
  const ppg = Number(p.actual_ppg || 0);
  const trend = Number(p.trend_30d || 0);
  return fc + ppg * 65 + trend * 0.25;
}

export default function Dashboard() {
  const [leagueId, setLeagueId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [isDynasty, setIsDynasty] = useState(false);
  const [data, setData] = useState<LeagueReport | null>(null);
  const [selectedRosterId, setSelectedRosterId] = useState<number | null>(null);
  const [tradeStyleFilter, setTradeStyleFilter] = useState<"ALL" | "1-for-1" | "PACKAGE">("ALL");
  const [copiedTradeKey, setCopiedTradeKey] = useState<string | null>(null);

  // Interactive Trade Calculator state
  const [calcSearch, setCalcSearch] = useState("");
  const [giveIds, setGiveIds] = useState<string[]>([]);
  const [getIds, setGetIds] = useState<string[]>([]);

  const [recap, setRecap] = useState<WeeklyRecap | null>(null);
  const [recapLoading, setRecapLoading] = useState(false);
  const [copiedRecap, setCopiedRecap] = useState(false);
  const [loading, setLoading] = useState(false);
  const [wakingUpRender, setWakingUpRender] = useState(false);
  const [error, setError] = useState("");
  const wakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isRequestActive = loading || recapLoading;

  useEffect(() => {
    if (isRequestActive) {
      wakeTimerRef.current = setTimeout(() => {
        setWakingUpRender(true);
      }, 3500);
    } else {
      if (wakeTimerRef.current) {
        clearTimeout(wakeTimerRef.current);
        wakeTimerRef.current = null;
      }
      setWakingUpRender(false);
    }

    return () => {
      if (wakeTimerRef.current) {
        clearTimeout(wakeTimerRef.current);
        wakeTimerRef.current = null;
      }
    };
  }, [isRequestActive]);

  function buildLeagueQuery() {
    const params = new URLSearchParams();
    if (isPrivate && espnS2.trim() && swid.trim()) {
      params.set("espn_s2", espnS2.trim());
      params.set("swid", swid.trim());
    }
    if (isDynasty) {
      params.set("is_dynasty", "true");
    }
    return params.toString() ? `?${params.toString()}` : "";
  }

  async function copyTradePitch(trade: TradeSuggestion, key: string) {
    const giveList = trade.give_players?.length ? trade.give_players : [trade.give_player];
    const getList = trade.get_players?.length ? trade.get_players : [trade.get_player];

    const giveSummary = giveList
      .map((p) => `${p.name} (${p.position}, ${p.actual_ppg} PPG)`)
      .join(" + ");
    const getSummary = getList
      .map((p) => `${p.name} (${p.position}, ${p.actual_ppg} PPG)`)
      .join(" + ");

    const pitch = [
      `Trade pitch for ${trade.team_b_owner}: my ${giveSummary} for your ${getSummary}.`,
      `Actual PPG delta is ${trade.box_score_diff >= 0 ? "+" : ""}${trade.box_score_diff.toFixed(1)} with balanced trade value.`,
    ].join(" ");

    try {
      await navigator.clipboard.writeText(pitch);
      setCopiedTradeKey(key);
      setTimeout(() => {
        setCopiedTradeKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setError("Could not copy to clipboard automatically—check browser permissions.");
    }
  }

  async function handleGenerateRecap() {
    if (!leagueId.trim()) return;
    setRecapLoading(true);
    setError("");
    try {
      const res = await fetch(
        `${API_BASE}/api/espn/${leagueId.trim()}/recap${buildLeagueQuery()}`,
        { method: "POST" }
      );
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "Failed to generate weekly recap");
      }
      const json: WeeklyRecap = await res.json();
      setRecap(json);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate weekly recap");
    } finally {
      setRecapLoading(false);
    }
  }

  async function handleCopyRecap() {
    if (!recap) return;
    try {
      await navigator.clipboard.writeText(recap.recap_text);
      setCopiedRecap(true);
      setTimeout(() => setCopiedRecap(false), 2000);
    } catch {
      setError("Could not copy recap to clipboard.");
    }
  }

  async function fetchLeague(rawInput: string) {
    const match = rawInput.match(/leagueId=(\d+)/) || rawInput.match(/^\s*(\d+)\s*$/);
    const idToFetch = match ? match[1] : rawInput.trim();
    if (!idToFetch) return;

    setLeagueId(idToFetch);
    setLoading(true);
    setError("");
    setRecap(null);
    setGiveIds([]);
    setGetIds([]);

    try {
      const query = buildLeagueQuery();
      const res = await fetch(`${API_BASE}/api/espn/${idToFetch}${query}`);

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "ESPN league not found");
      }
      const json: LeagueReport = await res.json();
      setData(json);
      if (json.teams.length > 0) {
        const firstId = json.teams[0].roster_id;
        setSelectedRosterId(firstId);
        const firstRoster = json.teams[0].players;
        const otherRoster = json.teams[1]?.players || json.market_players || [];
        if (firstRoster.length > 0) setGiveIds([firstRoster[0].espn_id]);
        if (otherRoster.length > 0) setGetIds([otherRoster[0].espn_id]);
      } else {
        setSelectedRosterId(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to connect to backend");
    } finally {
      setLoading(false);
    }
  }

  const activeTeam = useMemo(() => {
    if (!data?.teams.length) return null;
    return data.teams.find((t) => t.roster_id === selectedRosterId) || data.teams[0];
  }, [data, selectedRosterId]);

  // All selectable players across league rosters + FantasyCalc market pool
  const playerCatalog = useMemo(() => {
    if (!data) return [] as Player[];
    const map = new Map<string, Player>();
    for (const p of data.market_players || []) {
      map.set(String(p.espn_id), p);
    }
    for (const t of data.teams) {
      for (const p of t.players) {
        map.set(String(p.espn_id), p);
      }
    }
    return Array.from(map.values()).sort((a, b) => scorePlayer(b) - scorePlayer(a));
  }, [data]);

  const filteredCatalog = useMemo(() => {
    const q = calcSearch.trim().toLowerCase();
    if (!q) return playerCatalog.slice(0, 30);
    return playerCatalog
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.position.toLowerCase().includes(q) ||
          p.team.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [playerCatalog, calcSearch]);

  const givePlayersSelected = useMemo(
    () =>
      giveIds
        .map((id) => playerCatalog.find((p) => String(p.espn_id) === String(id)))
        .filter((p): p is Player => Boolean(p)),
    [giveIds, playerCatalog]
  );

  const getPlayersSelected = useMemo(
    () =>
      getIds
        .map((id) => playerCatalog.find((p) => String(p.espn_id) === String(id)))
        .filter((p): p is Player => Boolean(p)),
    [getIds, playerCatalog]
  );

  const calcSummary = useMemo(() => {
    const giveFc = givePlayersSelected.reduce((acc, p) => acc + Number(p.fc_value || 0), 0);
    const getFc = getPlayersSelected.reduce((acc, p) => acc + Number(p.fc_value || 0), 0);
    const giveAlgo = givePlayersSelected.reduce((acc, p) => acc + scorePlayer(p), 0);
    const getAlgo = getPlayersSelected.reduce((acc, p) => acc + scorePlayer(p), 0);
    const givePpg = givePlayersSelected.reduce((acc, p) => acc + Number(p.actual_ppg || 0), 0);
    const getPpg = getPlayersSelected.reduce((acc, p) => acc + Number(p.actual_ppg || 0), 0);

    const fcDiff = Math.round(getFc - giveFc);
    const algoDiff = Math.round(getAlgo - giveAlgo);
    const ppgDiff = Number((getPpg - givePpg).toFixed(1));

    let verdict = "Add Players to Evaluate";
    let badgeTone = "bg-[#2563EB]/20 text-[#60A5FA]";
    if (givePlayersSelected.length > 0 && getPlayersSelected.length > 0) {
      if (Math.abs(algoDiff) <= 500) {
        verdict = "Fair Deal (RosterLab + FantasyCalc Balanced)";
        badgeTone = "bg-[#2563EB]/25 text-[#60A5FA]";
      } else if (algoDiff > 500) {
        verdict = `Good Deal for You (+${algoDiff.toLocaleString()} Algo Value)`;
        badgeTone = "bg-[#2563EB] text-white";
      } else {
        verdict = `You Are Overpaying (${algoDiff.toLocaleString()} Algo Value)`;
        badgeTone = "bg-[#DC2626]/20 text-[#EF4444]";
      }
    }

    // Suggest equalizer players near the absolute value gap
    const gapNeeded = Math.abs(fcDiff);
    const selectedSet = new Set([...giveIds, ...getIds]);
    const equalizers =
      gapNeeded > 250
        ? playerCatalog
            .filter(
              (p) =>
                !selectedSet.has(String(p.espn_id)) &&
                Math.abs(Number(p.fc_value || 0) - gapNeeded) <= Math.max(850, gapNeeded * 0.35)
            )
            .slice(0, 4)
        : [];

    return {
      giveFc: Math.round(giveFc),
      getFc: Math.round(getFc),
      givePpg: Number(givePpg.toFixed(1)),
      getPpg: Number(getPpg.toFixed(1)),
      fcDiff,
      algoDiff,
      ppgDiff,
      verdict,
      badgeTone,
      equalizers,
    };
  }, [givePlayersSelected, getPlayersSelected, giveIds, getIds, playerCatalog]);

  const powerRankings = useMemo(() => {
    if (!data) return [] as PowerRankingRow[];
    if (data.power_rankings?.length) return data.power_rankings;

    const rows: PowerRankingRow[] = data.teams.map((t) => {
      const posValues: Record<"QB" | "RB" | "WR" | "TE", number> = {
        QB: 0,
        RB: 0,
        WR: 0,
        TE: 0,
      };
      let score = 0;
      let ppgSum = 0;

      for (const p of t.players) {
        const pos = p.position as "QB" | "RB" | "WR" | "TE";
        const val = Number(p.fc_value || 0);
        if (pos in posValues) posValues[pos] = Number((posValues[pos] + val).toFixed(1));
        score += scorePlayer(p);
        ppgSum += Number(p.actual_ppg || 0);
      }

      return {
        power_rank: 1,
        roster_id: t.roster_id,
        owner: t.owner,
        actual_record: t.actual_record,
        all_play_record: t.all_play_record,
        schedule_luck: t.schedule_luck,
        total_value: Number((posValues.QB + posValues.RB + posValues.WR + posValues.TE).toFixed(1)),
        rosterlab_score: Number(score.toFixed(1)),
        avg_ppg: Number(ppgSum.toFixed(1)),
        pos_values: posValues,
        pos_ranks: { QB: 1, RB: 1, WR: 1, TE: 1 },
      };
    });

    (["QB", "RB", "WR", "TE"] as const).forEach((pos) => {
      const sortedByPos = [...rows].sort((a, b) => b.pos_values[pos] - a.pos_values[pos]);
      sortedByPos.forEach((row, i) => {
        row.pos_ranks[pos] = i + 1;
      });
    });

    return rows
      .sort((a, b) => b.rosterlab_score - a.rosterlab_score)
      .map((r, idx) => ({ ...r, power_rank: idx + 1 }));
  }, [data]);

  const maxPowerValue = useMemo(() => {
    const highest = Math.max(...powerRankings.map((r) => r.total_value), 1);
    return highest;
  }, [powerRankings]);

  const activePowerRow = useMemo(() => {
    if (!activeTeam) return null;
    return powerRankings.find((r) => r.roster_id === activeTeam.roster_id) || null;
  }, [powerRankings, activeTeam]);

  const teamTrades = useMemo(() => {
    if (!data) return [];
    if (!activeTeam) return data.trades;

    const oriented: TradeSuggestion[] = [];
    for (const t of data.trades) {
      const giveList = t.give_players?.length ? t.give_players : [t.give_player];
      const getList = t.get_players?.length ? t.get_players : [t.get_player];

      if (t.team_a_id === activeTeam.roster_id) {
        const kind =
          t.trade_type ||
          (giveList.length === 1 && getList.length === 1
            ? "1-for-1"
            : `${giveList.length}-for-${getList.length}`);
        oriented.push({
          ...t,
          trade_type: kind,
          give_players: giveList,
          get_players: getList,
        });
      } else if (t.team_b_id === activeTeam.roster_id) {
        const kind = `${getList.length}-for-${giveList.length}`;
        oriented.push({
          ...t,
          trade_type: kind,
          box_score_diff: Number((-t.box_score_diff).toFixed(1)),
          value_diff: t.value_diff !== undefined ? -t.value_diff : undefined,
          team_a_id: t.team_b_id,
          team_a_owner: t.team_b_owner,
          give_player: getList[0],
          give_players: getList,
          team_b_id: t.team_a_id,
          team_b_owner: t.team_a_owner,
          get_player: giveList[0],
          get_players: giveList,
        });
      }
    }

    const pool = oriented.length > 0 ? oriented : data.trades;
    return pool.filter((t) => {
      const totalPlayers = (t.give_players?.length ?? 1) + (t.get_players?.length ?? 1);
      if (tradeStyleFilter === "1-for-1") return totalPlayers === 2;
      if (tradeStyleFilter === "PACKAGE") return totalPlayers > 2;
      return true;
    });
  }, [data, activeTeam, tradeStyleFilter]);

  function toggleGivePlayer(id: string) {
    setGiveIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleGetPlayer(id: string) {
    setGetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function loadTradeIntoCalculator(trade: TradeSuggestion) {
    const gList = trade.give_players?.length ? trade.give_players : [trade.give_player];
    const tList = trade.get_players?.length ? trade.get_players : [trade.get_player];
    setGiveIds(gList.map((p) => String(p.espn_id)));
    setGetIds(tList.map((p) => String(p.espn_id)));
  }

  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F9FAFB] p-4 sm:p-8 tabular-nums">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262B32]">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Roster<span className="text-[#3B82F6]">Lab</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#9CA3AF]">
              Power rankings, trade calculator, balanced trade finder, and weekly recaps
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[#181B1F] border border-[#262B32] p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => setIsDynasty(false)}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                !isDynasty ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-[#F9FAFB]"
              }`}
            >
              Redraft
            </button>
            <button
              type="button"
              onClick={() => setIsDynasty(true)}
              className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                isDynasty ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-[#F9FAFB]"
              }`}
            >
              Dynasty
            </button>
          </div>
        </header>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchLeague(leagueId);
          }}
          className="flex flex-col sm:flex-row gap-3 p-3.5 rounded-2xl bg-[#181B1F] border border-[#262B32]"
        >
          <input
            type="text"
            placeholder="Paste ESPN League ID or full ESPN URL..."
            value={leagueId}
            onChange={(e) => setLeagueId(e.target.value)}
            className="flex-1 rounded-xl px-4 py-2.5 text-sm bg-[#121417] border border-[#262B32] text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#3B82F6] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setIsPrivate((prev) => !prev)}
            className="px-3.5 py-2.5 rounded-xl bg-[#121417] border border-[#262B32] text-xs font-bold text-[#9CA3AF] hover:text-[#F9FAFB] transition cursor-pointer"
          >
            {isPrivate ? "Hide Cookies" : "Private League?"}
          </button>
          <button
            type="submit"
            disabled={isRequestActive || !leagueId.trim()}
            className="bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-bold px-6 py-2.5 rounded-xl text-sm transition cursor-pointer"
          >
            {loading ? "Crunching..." : "Analyze"}
          </button>
        </form>

        {isPrivate && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#181B1F] border border-[#262B32]">
            <input
              type="text"
              placeholder="espn_s2 cookie..."
              value={espnS2}
              onChange={(e) => setEspnS2(e.target.value)}
              className="rounded-xl px-3.5 py-2 text-xs font-mono bg-[#121417] border border-[#262B32] text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#3B82F6] focus:outline-none"
            />
            <input
              type="text"
              placeholder="SWID cookie { ... }..."
              value={swid}
              onChange={(e) => setSwid(e.target.value)}
              className="rounded-xl px-3.5 py-2 text-xs font-mono bg-[#121417] border border-[#262B32] text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#3B82F6] focus:outline-none"
            />
          </div>
        )}

        {wakingUpRender && (
          <div className="bg-amber-500/15 border border-amber-500/40 text-amber-300 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
            <span>Waking up the backend server (~30–60s on first load)...</span>
          </div>
        )}

        {error && (
          <div className="bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#EF4444] px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {data && (
          <>
            {/* League Overview + Single Master Team Selector */}
            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#60A5FA]">
                    League Overview
                  </span>
                  <h2 className="text-xl font-black mt-0.5">{data.league_name}</h2>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Season {data.season} • Week {data.week} • {data.teams.length} Teams •{" "}
                    {isDynasty ? "Dynasty" : "Redraft"}
                  </p>
                </div>

                {data.teams.length > 0 && (
                  <div className="flex items-center gap-2">
                    <label htmlFor="master-team-select" className="text-xs font-semibold text-[#9CA3AF]">
                      Team:
                    </label>
                    <select
                      id="master-team-select"
                      value={activeTeam?.roster_id ?? data.teams[0].roster_id}
                      onChange={(e) => setSelectedRosterId(Number(e.target.value))}
                      className="rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold bg-[#121417] border border-[#262B32] text-[#F9FAFB] focus:border-[#3B82F6] focus:outline-none cursor-pointer"
                    >
                      {data.teams.map((t) => (
                        <option key={t.roster_id} value={t.roster_id}>
                          {t.owner} ({t.actual_record})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {activeTeam && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-[#262B32]">
                  <div>
                    <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">Power Rank</p>
                    <p className="text-lg font-black mt-0.5 text-[#60A5FA]">
                      #{activePowerRow?.power_rank ?? 1}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">Actual Record</p>
                    <p className="text-lg font-black mt-0.5">{activeTeam.actual_record}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">All-Play</p>
                    <p className="text-lg font-black mt-0.5">{activeTeam.all_play_record}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">Schedule Luck</p>
                    <p
                      className={`text-lg font-black mt-0.5 ${
                        activeTeam.schedule_luck < 0 ? "text-[#60A5FA]" : "text-[#EF4444]"
                      }`}
                    >
                      {activeTeam.schedule_luck >= 0 ? "+" : ""}
                      {activeTeam.schedule_luck.toFixed(1)}
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* Power Rankings & Positional Value Chart */}
            {powerRankings.length > 0 && (
              <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider">
                      League Power Rankings &amp; Positional Value
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Ranked by RosterLab composite score (FantasyCalc trade value + actual PPG output)
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-bold text-[#9CA3AF]">
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#2563EB]" /> QB
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#38BDF8]" /> RB
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#6366F1]" /> WR
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#818CF8]" /> TE
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  {powerRankings.map((row) => {
                    const isSelected = activeTeam?.roster_id === row.roster_id;
                    const qbPct = (row.pos_values.QB / maxPowerValue) * 100;
                    const rbPct = (row.pos_values.RB / maxPowerValue) * 100;
                    const wrPct = (row.pos_values.WR / maxPowerValue) * 100;
                    const tePct = (row.pos_values.TE / maxPowerValue) * 100;

                    return (
                      <div
                        key={row.roster_id}
                        onClick={() => setSelectedRosterId(row.roster_id)}
                        className={`p-3.5 rounded-xl border transition cursor-pointer ${
                          isSelected
                            ? "bg-[#121417] border-[#3B82F6]"
                            : "bg-[#121417]/70 border-[#262B32] hover:border-[#374151]"
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2.5">
                            <span className="w-6 h-6 rounded-full bg-[#2563EB]/20 text-[#60A5FA] text-xs font-black flex items-center justify-center">
                              {row.power_rank}
                            </span>
                            <span className="font-bold text-sm">{row.owner}</span>
                            <span className="text-xs text-[#9CA3AF]">({row.actual_record})</span>
                          </div>

                          <div className="flex items-center gap-4 text-xs">
                            <span className="text-[#9CA3AF]">
                              PPG: <strong className="text-[#F9FAFB]">{row.avg_ppg.toFixed(1)}</strong>
                            </span>
                            <span className="font-extrabold text-[#60A5FA]">
                              {row.total_value.toLocaleString()} FC Val
                            </span>
                          </div>
                        </div>

                        <div className="w-full h-2.5 rounded-full bg-[#181B1F] overflow-hidden flex">
                          <div style={{ width: `${qbPct}%` }} className="bg-[#2563EB] h-full" />
                          <div style={{ width: `${rbPct}%` }} className="bg-[#38BDF8] h-full" />
                          <div style={{ width: `${wrPct}%` }} className="bg-[#6366F1] h-full" />
                          <div style={{ width: `${tePct}%` }} className="bg-[#818CF8] h-full" />
                        </div>

                        <div className="flex flex-wrap gap-3 mt-2 text-[11px] text-[#9CA3AF]">
                          <span>QB #{row.pos_ranks.QB} ({row.pos_values.QB.toFixed(0)})</span>
                          <span>RB #{row.pos_ranks.RB} ({row.pos_values.RB.toFixed(0)})</span>
                          <span>WR #{row.pos_ranks.WR} ({row.pos_values.WR.toFixed(0)})</span>
                          <span>TE #{row.pos_ranks.TE} ({row.pos_values.TE.toFixed(0)})</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Interactive Trade Calculator */}
            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">
                    Trade Calculator
                  </h3>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Select players you Give and Get to grade fairness and find equalizer players
                  </p>
                </div>

                <span className={`px-3 py-1 rounded-full text-xs font-extrabold ${calcSummary.badgeTone}`}>
                  {calcSummary.verdict}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Give Side */}
                <div className="p-4 rounded-xl bg-[#121417] border border-[#262B32] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase text-[#EF4444]">
                      You Give ({givePlayersSelected.length})
                    </span>
                    <span className="text-xs font-bold text-[#9CA3AF]">
                      FC: {calcSummary.giveFc.toLocaleString()} • {calcSummary.givePpg.toFixed(1)} PPG
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 min-h-7">
                    {givePlayersSelected.length === 0 ? (
                      <span className="text-xs text-[#6B7280]">Click a player below to add</span>
                    ) : (
                      givePlayersSelected.map((p) => (
                        <button
                          key={p.espn_id}
                          type="button"
                          onClick={() => toggleGivePlayer(String(p.espn_id))}
                          className="px-2.5 py-1 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs font-bold text-[#FCA5A5] hover:bg-[#EF4444]/25 cursor-pointer"
                        >
                          {p.name} ({p.position}) ×
                        </button>
                      ))
                    )}
                  </div>
                </div>

                {/* Get Side */}
                <div className="p-4 rounded-xl bg-[#121417] border border-[#262B32] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold uppercase text-[#60A5FA]">
                      You Get ({getPlayersSelected.length})
                    </span>
                    <span className="text-xs font-bold text-[#9CA3AF]">
                      FC: {calcSummary.getFc.toLocaleString()} • {calcSummary.getPpg.toFixed(1)} PPG
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 min-h-7">
                    {getPlayersSelected.length === 0 ? (
                      <span className="text-xs text-[#6B7280]">Click a player below to add</span>
                    ) : (
                      getPlayersSelected.map((p) => (
                        <button
                          key={p.espn_id}
                          type="button"
                          onClick={() => toggleGetPlayer(String(p.espn_id))}
                          className="px-2.5 py-1 rounded-lg bg-[#2563EB]/20 border border-[#3B82F6]/40 text-xs font-bold text-[#93C5FD] hover:bg-[#2563EB]/30 cursor-pointer"
                        >
                          {p.name} ({p.position}) ×
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 p-3 rounded-xl bg-[#121417] border border-[#262B32] text-center">
                <div>
                  <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">FC Value Diff</p>
                  <p className="text-sm sm:text-base font-black mt-0.5 text-[#60A5FA]">
                    {calcSummary.fcDiff >= 0 ? "+" : ""}
                    {calcSummary.fcDiff.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">RosterLab Algo Diff</p>
                  <p className="text-sm sm:text-base font-black mt-0.5 text-[#60A5FA]">
                    {calcSummary.algoDiff >= 0 ? "+" : ""}
                    {calcSummary.algoDiff.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">Actual PPG Diff</p>
                  <p className="text-sm sm:text-base font-black mt-0.5">
                    {calcSummary.ppgDiff >= 0 ? "+" : ""}
                    {calcSummary.ppgDiff.toFixed(1)}
                  </p>
                </div>
              </div>

              {calcSummary.equalizers.length > 0 && (
                <div className="p-3 rounded-xl bg-[#121417] border border-[#262B32] space-y-2">
                  <p className="text-[11px] font-bold uppercase text-[#9CA3AF]">
                    Players Near Value Gap ({Math.abs(calcSummary.fcDiff).toLocaleString()} FC) to Equalize
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {calcSummary.equalizers.map((eq) => (
                      <button
                        key={eq.espn_id}
                        type="button"
                        onClick={() =>
                          calcSummary.fcDiff > 0
                            ? toggleGivePlayer(String(eq.espn_id))
                            : toggleGetPlayer(String(eq.espn_id))
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#181B1F] border border-[#262B32] hover:border-[#3B82F6] text-xs font-bold cursor-pointer"
                      >
                        + {eq.name} ({eq.position}) • {Math.round(Number(eq.fc_value || 0)).toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Player Picker */}
              <div className="space-y-2">
                <input
                  type="text"
                  placeholder="Search player name, position (QB/RB/WR/TE), or NFL team..."
                  value={calcSearch}
                  onChange={(e) => setCalcSearch(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm bg-[#121417] border border-[#262B32] text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#3B82F6] focus:outline-none"
                />
                <div className="max-h-48 overflow-y-auto divide-y divide-[#262B32] rounded-xl border border-[#262B32] bg-[#121417]">
                  {filteredCatalog.map((p) => {
                    const pid = String(p.espn_id);
                    const inGive = giveIds.includes(pid);
                    const inGet = getIds.includes(pid);

                    return (
                      <div
                        key={pid}
                        className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold">{p.name}</span>{" "}
                          <span className="text-[#9CA3AF]">
                            {p.position} • {p.team} • {Math.round(Number(p.fc_value || 0)).toLocaleString()} FC •{" "}
                            {Number(p.actual_ppg || 0).toFixed(1)} PPG
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleGivePlayer(pid)}
                            className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                              inGive
                                ? "bg-[#EF4444] text-white"
                                : "bg-[#181B1F] text-[#9CA3AF] hover:text-[#F9FAFB]"
                            }`}
                          >
                            Give
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleGetPlayer(pid)}
                            className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                              inGet
                                ? "bg-[#2563EB] text-white"
                                : "bg-[#181B1F] text-[#9CA3AF] hover:text-[#F9FAFB]"
                            }`}
                          >
                            Get
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Active Team Roster Table */}
            {activeTeam && (
              <section className="rounded-2xl bg-[#181B1F] border border-[#262B32] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#262B32] flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">
                    {activeTeam.owner} — Roster &amp; Trade Values
                  </h3>
                  <span className="text-[11px] font-semibold text-[#9CA3AF]">Actual PPG / FC Value</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-[#262B32] text-[11px] uppercase text-[#9CA3AF]">
                      <tr>
                        <th className="py-2.5 px-4">Player</th>
                        <th className="py-2.5 px-3">Pos</th>
                        <th className="py-2.5 px-3 text-right">PPG</th>
                        <th className="py-2.5 px-3 text-right">FC Value</th>
                        <th className="py-2.5 px-3 text-right">Luck Δ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#262B32]">
                      {activeTeam.players.map((p) => (
                        <tr key={p.espn_id}>
                          <td className="py-3 px-4 font-bold">
                            {p.name}{" "}
                            <span className="text-xs font-normal text-[#9CA3AF]">{p.team}</span>
                          </td>
                          <td className="py-3 px-3 text-xs font-semibold text-[#9CA3AF]">
                            {p.position}
                          </td>
                          <td className="py-3 px-3 text-right font-bold">
                            {Number(p.actual_ppg).toFixed(1)}
                          </td>
                          <td className="py-3 px-3 text-right text-[#60A5FA] font-bold">
                            {Math.round(Number(p.fc_value || 0)).toLocaleString()}
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-extrabold ${
                              Number(p.luck_delta) < 0 ? "text-[#60A5FA]" : "text-[#EF4444]"
                            }`}
                          >
                            {Number(p.luck_delta) > 0 ? "+" : ""}
                            {Number(p.luck_delta).toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Best Balanced Trades */}
            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">
                    Realistic Trade Finder {activeTeam ? `for ${activeTeam.owner}` : ""}
                  </h3>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Balanced 1-for-1, 2-for-1, and 1-for-2 packages ranked via RosterLab + FantasyCalc
                  </p>
                </div>

                <div className="inline-flex rounded-xl bg-[#121417] border border-[#262B32] p-1 text-xs font-bold">
                  {(
                    [
                      { id: "ALL", label: "All Deals" },
                      { id: "1-for-1", label: "1-for-1" },
                      { id: "PACKAGE", label: "2-for-1 / 1-for-2" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTradeStyleFilter(opt.id)}
                      className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                        tradeStyleFilter === opt.id
                          ? "bg-[#2563EB] text-white"
                          : "text-[#9CA3AF] hover:text-[#F9FAFB]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {teamTrades.length === 0 ? (
                <p className="text-xs text-[#9CA3AF] py-3">
                  No balanced trades match that filter—switch to All Deals to see every option for this team.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {teamTrades.map((trade, i) => {
                    const giveList = trade.give_players?.length
                      ? trade.give_players
                      : [trade.give_player];
                    const getList = trade.get_players?.length
                      ? trade.get_players
                      : [trade.get_player];
                    const dealLabel =
                      trade.trade_type || `${giveList.length}-for-${getList.length}`;
                    const key = `${giveList.map((p) => p.espn_id).join("-")}_${getList
                      .map((p) => p.espn_id)
                      .join("-")}_${i}`;

                    return (
                      <div
                        key={key}
                        className="p-4 rounded-xl bg-[#121417] border border-[#262B32] flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-[#2563EB]/20 text-[#60A5FA] font-extrabold text-[11px]">
                                {dealLabel}
                              </span>
                              <span className="font-semibold text-[#9CA3AF]">
                                with {trade.team_b_owner}
                              </span>
                            </div>
                            <span className="font-extrabold text-[#60A5FA]">
                              PPG Δ {trade.box_score_diff >= 0 ? "+" : ""}
                              {trade.box_score_diff.toFixed(1)}
                            </span>
                          </div>

                          <div className="text-xs sm:text-sm space-y-1">
                            <p className="font-bold">
                              <span className="text-[#EF4444]">Give:</span>{" "}
                              {formatPlayerList(giveList)}
                            </p>
                            <p className="font-bold">
                              <span className="text-[#60A5FA]">Get:</span>{" "}
                              {formatPlayerList(getList)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => loadTradeIntoCalculator(trade)}
                            className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#181B1F] border border-[#262B32] hover:border-[#3B82F6] transition cursor-pointer"
                          >
                            Test in Calc
                          </button>
                          <button
                            type="button"
                            onClick={() => copyTradePitch(trade, key)}
                            className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition cursor-pointer"
                          >
                            {copiedTradeKey === key ? "Copied Trade Pitch!" : "Copy Trade Pitch"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Weekly Recap */}
            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">Weekly Recap</h3>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Generate a shareable summary of the latest week&apos;s matchups and luck swings
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {recap && (
                    <button
                      type="button"
                      onClick={handleCopyRecap}
                      className="px-3 py-1.5 rounded-full text-xs font-bold bg-[#121417] border border-[#262B32] hover:border-[#3B82F6] transition cursor-pointer"
                    >
                      {copiedRecap ? "Copied" : "Copy"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleGenerateRecap}
                    disabled={!leagueId.trim() || isRequestActive}
                    className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50 transition cursor-pointer"
                  >
                    {recapLoading ? "Generating..." : "Generate Recap"}
                  </button>
                </div>
              </div>

              {recap && (
                <div className="p-3.5 rounded-xl bg-[#121417] border border-[#262B32] text-xs sm:text-sm whitespace-pre-wrap leading-relaxed">
                  {recap.recap_text}
                </div>
              )}
            </section>
          </>
        )}

        <footer className="pt-2 pb-4 text-center text-xs text-[#6B7280]">
          Trade values powered by{" "}
          <a
            href="https://fantasycalc.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#60A5FA] underline hover:text-[#93C5FD]"
          >
            FantasyCalc
          </a>
        </footer>
      </div>
    </div>
  );
}