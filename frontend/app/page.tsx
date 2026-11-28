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
  injury_status?: string;
  injury_headline?: string;
  injury_description?: string;
  injury_published?: string;
  injury_url?: string;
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
  wins?: number;
  losses?: number;
  points_for?: number;
  points_against?: number;
  playoff_odds?: number;
  actual_record: string;
  all_play_record: string;
  schedule_luck: number;
  players: Player[];
}

interface StandingRow {
  seed: number;
  roster_id: number;
  owner: string;
  wins: number;
  losses: number;
  actual_record: string;
  all_play_record: string;
  points_for: number;
  points_against: number;
  point_diff: number;
  schedule_luck: number;
  playoff_odds: number;
  clinched_spot: boolean;
}

interface BracketSeed {
  seed: number;
  owner: string;
  record: string;
  pf: number;
}

interface BracketMatchup {
  matchup: string;
  bye_seed?: BracketSeed | null;
  higher_seed?: BracketSeed | null;
  lower_seed?: BracketSeed | null;
}

interface ScheduleMatchup {
  week: number;
  home_id: number;
  home_name: string;
  home_pts: number;
  away_id: number;
  away_name: string;
  away_pts: number;
}

interface InjuryNewsItem {
  id: string;
  tag: "INJURY" | "SUSPENSION" | string;
  headline: string;
  description: string;
  published: string;
  url: string;
}

interface PowerRankingRow {
  power_rank: number;
  roster_id: number;
  owner: string;
  actual_record: string;
  all_play_record: string;
  schedule_luck: number;
  points_for?: number;
  points_against?: number;
  playoff_odds?: number;
  total_value: number;
  rosterlab_score: number;
  avg_ppg: number;
  pos_values: Record<"QB" | "RB" | "WR" | "TE", number>;
  pos_ranks: Record<"QB" | "RB" | "WR" | "TE", number>;
}

interface TradeDeadlineInfo {
  has_deadline: boolean;
  deadline_ms: number | null;
  deadline_date: string;
  is_passed: boolean;
}

interface LeagueReport {
  league_name: string;
  week: number;
  season: string;
  is_dynasty?: boolean;
  playoff_team_count?: number | null;
  trade_deadline?: TradeDeadlineInfo;
  teams: Team[];
  standings?: StandingRow[];
  playoff_bracket?: BracketMatchup[];
  schedule?: ScheduleMatchup[];
  power_rankings?: PowerRankingRow[];
  market_players?: Player[];
  injury_news?: InjuryNewsItem[];
  trades: TradeSuggestion[];
}

interface WeeklyRecap {
  league_name: string;
  week: number | null;
  recap_text: string;
}

type ToolPanel = "NONE" | "CALC" | "FINDER" | "BRACKET_POWER" | "INJURIES" | "RECAP";

function formatPlayerList(players: Player[]): string {
  return players.map((p) => `${p.name} (${p.position})`).join(" + ");
}

function scorePlayer(p: Player): number {
  const fc = Number(p.fc_value || 0);
  const ppg = Number(p.actual_ppg || 0);
  const trend = Number(p.trend_30d || 0);
  return fc + ppg * 65 + trend * 0.25;
}

function getValueTier(fcVal: number): {
  score100: number;
  label: string;
  barColor: string;
  textColor: string;
} {
  const clamped = Math.max(0, Math.min(100, Math.round(fcVal / 100)));
  if (clamped >= 70) {
    return {
      score100: clamped,
      label: "Elite",
      barColor: "bg-emerald-500",
      textColor: "text-emerald-400",
    };
  }
  if (clamped >= 38) {
    return {
      score100: clamped,
      label: "Starter / Flex",
      barColor: "bg-amber-400",
      textColor: "text-amber-300",
    };
  }
  return {
    score100: clamped,
    label: "Depth / Bench",
    barColor: "bg-rose-500",
    textColor: "text-rose-400",
  };
}

function getRegressionScale(luckDelta: number): {
  markerPct: number;
  label: string;
  badgeColor: string;
} {
  const bounded = Math.max(-25, Math.min(25, luckDelta));
  const markerPct = Math.round(((bounded + 25) / 50) * 100);

  if (luckDelta <= -5) {
    return {
      markerPct,
      label: "Cold — Due to Bounce Back",
      badgeColor: "text-emerald-400",
    };
  }
  if (luckDelta >= 5) {
    return {
      markerPct,
      label: "Hot — Possible Regression",
      badgeColor: "text-rose-400",
    };
  }
  return {
    markerPct,
    label: "Steady Pace",
    badgeColor: "text-amber-300",
  };
}

function getScheduleLuckText(luck: number): { label: string; colorClass: string } {
  const absVal = Math.abs(luck).toFixed(1);
  if (luck <= -0.6) {
    return { label: `${absVal} wins unlucky`, colorClass: "text-emerald-400" };
  }
  if (luck >= 0.6) {
    return { label: `${absVal} wins lucky`, colorClass: "text-rose-400" };
  }
  return { label: "Average luck", colorClass: "text-amber-300" };
}

function getStatusBadgeStyle(statusLabel?: string): string {
  const s = (statusLabel || "Healthy").toLowerCase();
  if (s === "healthy") {
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/35";
  }
  if (s === "out" || s === "ir" || s === "suspended") {
    return "bg-rose-500/20 text-rose-300 border-rose-500/45";
  }
  return "bg-amber-400/15 text-amber-300 border-amber-400/40";
}

export default function Dashboard() {
  const [leagueId, setLeagueId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [isDynasty, setIsDynasty] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [activeTool, setActiveTool] = useState<ToolPanel>("NONE");

  const [data, setData] = useState<LeagueReport | null>(null);
  const [selectedRosterId, setSelectedRosterId] = useState<number | null>(null);
  const [selectedScheduleTeamId, setSelectedScheduleTeamId] = useState<number | null>(null);
  const [inspectedPlayer, setInspectedPlayer] = useState<Player | null>(null);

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
  const isTradeDeadlinePassed = Boolean(data?.trade_deadline?.is_passed);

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
    if (isTradeDeadlinePassed) return;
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
      `Actual PPG difference is ${trade.box_score_diff >= 0 ? "+" : ""}${trade.box_score_diff.toFixed(1)} with balanced market value.`,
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
    setInspectedPlayer(null);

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
        setSelectedScheduleTeamId(firstId);
        const firstRoster = json.teams[0].players;
        const otherRoster = json.teams[1]?.players || json.market_players || [];
        if (firstRoster.length > 0) setGiveIds([firstRoster[0].espn_id]);
        if (otherRoster.length > 0) setGetIds([otherRoster[0].espn_id]);
      } else {
        setSelectedRosterId(null);
        setSelectedScheduleTeamId(null);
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

  const scheduleTeamId = selectedScheduleTeamId ?? activeTeam?.roster_id ?? null;

  const scheduleTeamName = useMemo(() => {
    if (!data?.teams.length || scheduleTeamId === null) return "";
    return data.teams.find((t) => t.roster_id === scheduleTeamId)?.owner || "";
  }, [data, scheduleTeamId]);

  const selectedTeamSchedule = useMemo(() => {
    if (!data?.schedule?.length || scheduleTeamId === null) return [] as ScheduleMatchup[];
    return data.schedule.filter(
      (m) => m.home_id === scheduleTeamId || m.away_id === scheduleTeamId
    );
  }, [data, scheduleTeamId]);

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
    if (!q) return playerCatalog.slice(0, 24);
    return playerCatalog
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.position.toLowerCase().includes(q) ||
          p.team.toLowerCase().includes(q)
      )
      .slice(0, 24);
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

    let verdict = "Select Players to Grade";
    let badgeTone = "bg-amber-400/15 text-amber-300 border border-amber-400/35";
    if (givePlayersSelected.length > 0 && getPlayersSelected.length > 0) {
      if (Math.abs(algoDiff) <= 500) {
        verdict = "Fair Trade";
        badgeTone = "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40";
      } else if (algoDiff > 500) {
        verdict = `Good Deal for You (+${algoDiff.toLocaleString()})`;
        badgeTone = "bg-emerald-500 text-slate-950";
      } else {
        verdict = `You Overpay (${algoDiff.toLocaleString()})`;
        badgeTone = "bg-rose-500/20 text-rose-300 border border-rose-500/40";
      }
    }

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
            .slice(0, 3)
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
        points_for: t.points_for,
        points_against: t.points_against,
        playoff_odds: t.playoff_odds,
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

  const maxPowerValue = useMemo(
    () => Math.max(...powerRankings.map((r) => r.total_value), 1),
    [powerRankings]
  );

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
    if (isTradeDeadlinePassed) return;
    setGiveIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleGetPlayer(id: string) {
    if (isTradeDeadlinePassed) return;
    setGetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function loadTradeIntoCalculator(trade: TradeSuggestion) {
    if (isTradeDeadlinePassed) return;
    const gList = trade.give_players?.length ? trade.give_players : [trade.give_player];
    const tList = trade.get_players?.length ? trade.get_players : [trade.get_player];
    setGiveIds(gList.map((p) => String(p.espn_id)));
    setGetIds(tList.map((p) => String(p.espn_id)));
    setActiveTool("CALC");
  }

  function toggleTool(tool: ToolPanel) {
    setActiveTool((prev) => (prev === tool ? "NONE" : tool));
  }

  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F9FAFB] p-4 sm:p-8 tabular-nums">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262B32]">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Roster<span className="text-[#3B82F6]">Lab</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#9CA3AF]">
              League standings, playoff odds, team schedules, and on-demand trade &amp; news tools
            </p>
          </div>

          <div className="flex items-center gap-2">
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

            <button
              type="button"
              onClick={() => setShowAbout((prev) => !prev)}
              className="px-3.5 py-2 rounded-xl bg-[#181B1F] border border-[#262B32] hover:border-[#3B82F6] text-xs font-bold text-[#F9FAFB] transition cursor-pointer"
            >
              {showAbout ? "Close About" : "About"}
            </button>
          </div>
        </header>

        {showAbout && (
          <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/50 space-y-2 text-xs sm:text-sm">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#60A5FA]">
              About RosterLab &amp; How It Works
            </h2>
            <p className="text-[#D1D5DB] leading-relaxed">
              Built to surface real league standings, playoff odds, and schedules first while keeping
              trade calculators, trade finders, playoff seeding, and injury/suspension news one click away.
            </p>
            <p className="text-[#9CA3AF] leading-relaxed">
              <strong className="text-[#F9FAFB]">Data &amp; Scoring Algorithm:</strong> Pulls live
              ESPN league standings/settings/schedules, FantasyCalc trade values, nflverse/nflreadpy
              scoring efficiency, and ESPN NFL injury/suspension reports. RosterLab&apos;s composite
              score blends FantasyCalc market value, actual PPG, and 30-day trend (
              <code className="text-[#60A5FA]">fc_value + actual_ppg * 65 + trend_30d * 0.25</code>),
              respects your league&apos;s trade deadline, and builds playoff matchups from your league&apos;s
              configured playoff seed count.
            </p>
          </section>
        )}

        {/* League Input Bar */}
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
          <div className="bg-rose-500/15 border border-rose-500/40 text-rose-300 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {data && (
          <>
            {/* League Hub + Trade Deadline Status + Tool Launcher Buttons */}
            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#60A5FA]">
                      League Hub
                    </span>
                    {data.trade_deadline && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${
                          isTradeDeadlinePassed
                            ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                            : "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                        }`}
                      >
                        {isTradeDeadlinePassed
                          ? `Trade Deadline Passed (${data.trade_deadline.deadline_date})`
                          : data.trade_deadline.has_deadline
                          ? `Trade Deadline: ${data.trade_deadline.deadline_date}`
                          : "No Trade Deadline"}
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl font-black mt-0.5">{data.league_name}</h2>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Season {data.season} • Week {data.week} • {data.teams.length} Teams •{" "}
                    {isDynasty ? "Dynasty" : "Redraft"}
                  </p>
                </div>

                {data.teams.length > 0 && (
                  <div className="flex items-center gap-2">
                    <label htmlFor="master-team-select" className="text-xs font-semibold text-[#9CA3AF]">
                      Active Team:
                    </label>
                    <select
                      id="master-team-select"
                      value={activeTeam?.roster_id ?? data.teams[0].roster_id}
                      onChange={(e) => {
                        const nextId = Number(e.target.value);
                        setSelectedRosterId(nextId);
                        setSelectedScheduleTeamId(nextId);
                      }}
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

              {/* Clean Tool Launcher Buttons */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-[#262B32]">
                {(
                  [
                    { id: "CALC", label: "Trade Calculator" },
                    { id: "FINDER", label: "Trade Finder" },
                    ...(data.playoff_bracket && data.playoff_bracket.length > 0
                      ? [{ id: "BRACKET_POWER" as const, label: "Playoff Seeding & Power" }]
                      : [{ id: "BRACKET_POWER" as const, label: "Power Rankings" }]),
                    { id: "INJURIES", label: "Injury & Suspension Wire" },
                    { id: "RECAP", label: "Weekly Recap" },
                  ] as const
                ).map((btn) => {
                  const isOpen = activeTool === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => toggleTool(btn.id)}
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        isOpen
                          ? "bg-[#2563EB] text-white border-[#3B82F6]"
                          : "bg-[#121417] text-[#D1D5DB] border-[#262B32] hover:border-[#3B82F6]"
                      }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* On-Demand Tool Drawer: Trade Calculator */}
            {activeTool === "CALC" && (
              <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/40 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                      Trade Calculator
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Pick players you Give and Get to see trade fairness, PPG change, and equalizers
                    </p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-extrabold ${calcSummary.badgeTone}`}>
                    {calcSummary.verdict}
                  </span>
                </div>

                {isTradeDeadlinePassed ? (
                  <div className="p-6 rounded-xl bg-[#121417] border border-rose-500/35 text-center space-y-1">
                    <p className="text-sm font-extrabold text-rose-300">
                      Trades Are Locked — League Trade Deadline Passed ({data.trade_deadline?.deadline_date})
                    </p>
                    <p className="text-xs text-[#9CA3AF]">
                      Trade calculator and trade actions are blurred out after your league&apos;s deadline.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-3.5 rounded-xl bg-[#121417] border border-[#262B32] space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-extrabold uppercase text-rose-400">
                            You Give ({givePlayersSelected.length})
                          </span>
                          <span className="text-[#9CA3AF]">
                            {calcSummary.giveFc.toLocaleString()} FC • {calcSummary.givePpg.toFixed(1)} PPG
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 min-h-6">
                          {givePlayersSelected.length === 0 ? (
                            <span className="text-xs text-[#6B7280]">Click Give on players below</span>
                          ) : (
                            givePlayersSelected.map((p) => (
                              <button
                                key={p.espn_id}
                                type="button"
                                onClick={() => toggleGivePlayer(String(p.espn_id))}
                                className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs font-bold text-rose-300 cursor-pointer"
                              >
                                {p.name} ({p.position}) ×
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-[#121417] border border-[#262B32] space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-extrabold uppercase text-emerald-400">
                            You Get ({getPlayersSelected.length})
                          </span>
                          <span className="text-[#9CA3AF]">
                            {calcSummary.getFc.toLocaleString()} FC • {calcSummary.getPpg.toFixed(1)} PPG
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 min-h-6">
                          {getPlayersSelected.length === 0 ? (
                            <span className="text-xs text-[#6B7280]">Click Get on players below</span>
                          ) : (
                            getPlayersSelected.map((p) => (
                              <button
                                key={p.espn_id}
                                type="button"
                                onClick={() => toggleGetPlayer(String(p.espn_id))}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-300 cursor-pointer"
                              >
                                {p.name} ({p.position}) ×
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 p-3 rounded-xl bg-[#121417] border border-[#262B32] text-center text-xs">
                      <div>
                        <p className="text-[10px] uppercase text-[#9CA3AF]">Market Value Diff</p>
                        <p
                          className={`font-black mt-0.5 ${
                            calcSummary.fcDiff > 250
                              ? "text-emerald-400"
                              : calcSummary.fcDiff < -250
                              ? "text-rose-400"
                              : "text-amber-300"
                          }`}
                        >
                          {calcSummary.fcDiff >= 0 ? "+" : ""}
                          {calcSummary.fcDiff.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase text-[#9CA3AF]">RosterLab Score Diff</p>
                        <p
                          className={`font-black mt-0.5 ${
                            calcSummary.algoDiff > 250
                              ? "text-emerald-400"
                              : calcSummary.algoDiff < -250
                              ? "text-rose-400"
                              : "text-amber-300"
                          }`}
                        >
                          {calcSummary.algoDiff >= 0 ? "+" : ""}
                          {calcSummary.algoDiff.toLocaleString()}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase text-[#9CA3AF]">Actual PPG Diff</p>
                        <p
                          className={`font-black mt-0.5 ${
                            calcSummary.ppgDiff > 0.5
                              ? "text-emerald-400"
                              : calcSummary.ppgDiff < -0.5
                              ? "text-rose-400"
                              : "text-amber-300"
                          }`}
                        >
                          {calcSummary.ppgDiff >= 0 ? "+" : ""}
                          {calcSummary.ppgDiff.toFixed(1)}
                        </p>
                      </div>
                    </div>

                    {calcSummary.equalizers.length > 0 && (
                      <div className="p-3 rounded-xl bg-[#121417] border border-[#262B32] space-y-1.5">
                        <p className="text-[10px] font-bold uppercase text-[#9CA3AF]">
                          Players Near Value Gap ({Math.abs(calcSummary.fcDiff).toLocaleString()}) to Balance Offer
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
                              className="px-3 py-1 rounded-lg bg-[#181B1F] border border-[#262B32] hover:border-[#3B82F6] text-xs font-bold cursor-pointer"
                            >
                              + {eq.name} ({eq.position}) • {Math.round(Number(eq.fc_value || 0)).toLocaleString()}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      placeholder="Search player name, position, or NFL team..."
                      value={calcSearch}
                      onChange={(e) => setCalcSearch(e.target.value)}
                      className="w-full rounded-xl px-3.5 py-2 text-xs sm:text-sm bg-[#121417] border border-[#262B32] text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#3B82F6] focus:outline-none"
                    />
                    <div className="max-h-44 overflow-y-auto divide-y divide-[#262B32] rounded-xl border border-[#262B32] bg-[#121417]">
                      {filteredCatalog.map((p) => {
                        const pid = String(p.espn_id);
                        const inGive = giveIds.includes(pid);
                        const inGet = getIds.includes(pid);
                        return (
                          <div
                            key={pid}
                            className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                          >
                            <span className="truncate">
                              <strong>{p.name}</strong>{" "}
                              <span className="text-[#9CA3AF]">
                                {p.position} • {p.team} • {Math.round(Number(p.fc_value || 0)).toLocaleString()} FC •{" "}
                                {Number(p.actual_ppg || 0).toFixed(1)} PPG
                              </span>
                            </span>
                            <div className="flex gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleGivePlayer(pid)}
                                className={`px-2.5 py-1 rounded font-bold text-[11px] cursor-pointer ${
                                  inGive ? "bg-rose-500 text-white" : "bg-[#181B1F] text-[#9CA3AF]"
                                }`}
                              >
                                Give
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleGetPlayer(pid)}
                                className={`px-2.5 py-1 rounded font-bold text-[11px] cursor-pointer ${
                                  inGet ? "bg-emerald-500 text-slate-950" : "bg-[#181B1F] text-[#9CA3AF]"
                                }`}
                              >
                                Get
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            )}

            {/* On-Demand Tool Drawer: Trade Finder (Blurred if Trade Deadline Passed) */}
            {activeTool === "FINDER" && (
              <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/40 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                      Trade Finder {activeTeam ? `for ${activeTeam.owner}` : ""}
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Balanced 1-for-1, 2-for-1, and 1-for-2 packages ranked with market value + actual PPG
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

                <div className="relative">
                  {isTradeDeadlinePassed && (
                    <div className="absolute inset-0 z-10 rounded-xl bg-[#0B0D0E]/75 backdrop-blur-xs flex flex-col items-center justify-center p-4 text-center">
                      <span className="px-3 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-extrabold">
                        Trade Deadline Passed ({data.trade_deadline?.deadline_date})
                      </span>
                      <p className="text-xs text-[#9CA3AF] mt-1.5">
                        Trade suggestions are locked and blurred because your league&apos;s deadline has passed.
                      </p>
                    </div>
                  )}

                  <div
                    className={
                      isTradeDeadlinePassed
                        ? "blur-sm select-none pointer-events-none opacity-60"
                        : ""
                    }
                  >
                    {teamTrades.length === 0 ? (
                      <p className="text-xs text-[#9CA3AF] py-3">
                        No balanced trades match that filter—switch to All Deals to see every option.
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
                                  <span
                                    className={`font-extrabold ${
                                      trade.box_score_diff > 0.5
                                        ? "text-emerald-400"
                                        : trade.box_score_diff < -0.5
                                        ? "text-rose-400"
                                        : "text-amber-300"
                                    }`}
                                  >
                                    {trade.box_score_diff >= 0 ? "+" : ""}
                                    {trade.box_score_diff.toFixed(1)} PPG
                                  </span>
                                </div>

                                <div className="text-xs sm:text-sm space-y-1">
                                  <p className="font-bold">
                                    <span className="text-rose-400">Give:</span>{" "}
                                    {formatPlayerList(giveList)}
                                  </p>
                                  <p className="font-bold">
                                    <span className="text-emerald-400">Get:</span>{" "}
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
                                  Open in Calc
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copyTradePitch(trade, key)}
                                  className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition cursor-pointer"
                                >
                                  {copiedTradeKey === key ? "Copied Pitch!" : "Copy Pitch"}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* On-Demand Tool Drawer: Playoff Seeding (With Bye Seeds) & Power Rankings */}
            {activeTool === "BRACKET_POWER" && (
              <div
                className={`grid grid-cols-1 ${
                  data.playoff_bracket && data.playoff_bracket.length > 0 ? "lg:grid-cols-2" : ""
                } gap-6`}
              >
                {data.playoff_bracket && data.playoff_bracket.length > 0 && (
                  <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/40 space-y-3">
                    <div>
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                        Playoff Seeding ({data.playoff_team_count || 6}-Team Format)
                      </h3>
                      <p className="text-xs text-[#9CA3AF] mt-0.5">
                        Top seeds earn a first-round bye in 6-team brackets
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      {data.playoff_bracket.map((m, idx) => (
                        <div
                          key={`${m.matchup}-${idx}`}
                          className="p-3 rounded-xl bg-[#121417] border border-[#262B32] text-xs space-y-1.5"
                        >
                          <p className="text-[10px] font-bold uppercase text-[#60A5FA]">{m.matchup}</p>
                          {m.bye_seed ? (
                            <div className="flex items-center justify-between font-bold">
                              <span>
                                #{m.bye_seed.seed} {m.bye_seed.owner} ({m.bye_seed.record})
                              </span>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-extrabold">
                                BYE
                              </span>
                            </div>
                          ) : (
                            <>
                              {m.higher_seed && (
                                <div className="flex items-center justify-between font-bold">
                                  <span>
                                    #{m.higher_seed.seed} {m.higher_seed.owner} ({m.higher_seed.record})
                                  </span>
                                  <span className="text-emerald-400">
                                    {m.higher_seed.pf.toFixed(0)} PF
                                  </span>
                                </div>
                              )}
                              {m.lower_seed && (
                                <div className="flex items-center justify-between text-[#9CA3AF]">
                                  <span>
                                    #{m.lower_seed.seed} {m.lower_seed.owner} ({m.lower_seed.record})
                                  </span>
                                  <span>{m.lower_seed.pf.toFixed(0)} PF</span>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/40 space-y-3">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                    Roster Power Rankings
                  </h3>
                  <div className="space-y-2.5">
                    {powerRankings.map((row) => {
                      const pct = Math.min(100, Math.round((row.total_value / maxPowerValue) * 100));
                      return (
                        <div
                          key={row.roster_id}
                          className="p-3 rounded-xl bg-[#121417] border border-[#262B32] space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold">
                              #{row.power_rank} {row.owner}
                            </span>
                            <span className="font-extrabold text-[#60A5FA]">
                              {row.total_value.toLocaleString()} FC
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[#181B1F] overflow-hidden">
                            <div style={{ width: `${pct}%` }} className="h-full bg-[#2563EB]" />
                          </div>
                          <div className="flex flex-wrap gap-2 text-[10px] text-[#9CA3AF]">
                            <span>QB #{row.pos_ranks.QB}</span>
                            <span>RB #{row.pos_ranks.RB}</span>
                            <span>WR #{row.pos_ranks.WR}</span>
                            <span>TE #{row.pos_ranks.TE}</span>
                            <span>• {row.avg_ppg.toFixed(1)} PPG</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {/* On-Demand Tool Drawer: Injury & Suspension Wire */}
            {activeTool === "INJURIES" && (
              <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/40 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                      Injury &amp; Suspension Wire
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Recent NFL injury and suspension reports
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#9CA3AF]">
                    {(data.injury_news || []).length} Items
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(data.injury_news || []).map((item) => (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-xl bg-[#121417] border border-[#262B32] space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                            item.tag === "SUSPENSION"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-amber-400/15 text-amber-300"
                          }`}
                        >
                          {item.tag}
                        </span>
                        <span className="text-[10px] text-[#9CA3AF]">{item.published}</span>
                      </div>
                      <p className="font-bold leading-snug">{item.headline}</p>
                      {item.description && (
                        <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                          {item.description}
                        </p>
                      )}
                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block text-[11px] font-bold text-[#60A5FA] hover:underline pt-0.5"
                        >
                          Read full report →
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* On-Demand Tool Drawer: Weekly Recap */}
            {activeTool === "RECAP" && (
              <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#3B82F6]/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#60A5FA]">
                      Weekly Recap
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Copyable summary of standings leaders and schedule luck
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
            )}

            {/* Main League Home: Left = Standings + Playoff Odds, Right = Team Schedule Dropdown */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {data.standings && data.standings.length > 0 && (
                <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-3">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider">
                      League Standings &amp; Playoff Odds
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Click any team row to inspect its roster and schedule
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#262B32] text-[10px] uppercase text-[#9CA3AF]">
                        <tr>
                          <th className="py-2 pr-2">#</th>
                          <th className="py-2 px-2">Team</th>
                          <th className="py-2 px-2 text-right">Rec</th>
                          <th className="py-2 px-2 text-right">PF</th>
                          <th className="py-2 px-2 text-right">PA</th>
                          <th className="py-2 px-2 text-right">Playoff %</th>
                          <th className="py-2 pl-2 text-right">Schedule Luck</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#262B32]">
                        {data.standings.map((s) => {
                          const luckInfo = getScheduleLuckText(s.schedule_luck);
                          const isSelected = activeTeam?.roster_id === s.roster_id;
                          return (
                            <tr
                              key={s.roster_id}
                              onClick={() => {
                                setSelectedRosterId(s.roster_id);
                                setSelectedScheduleTeamId(s.roster_id);
                              }}
                              className={`cursor-pointer transition ${
                                isSelected ? "bg-[#2563EB]/15" : "hover:bg-[#121417]/70"
                              }`}
                            >
                              <td className="py-2.5 pr-2 font-black text-[#60A5FA]">{s.seed}</td>
                              <td className="py-2.5 px-2 font-bold truncate max-w-[130px]">
                                {s.owner}
                              </td>
                              <td className="py-2.5 px-2 text-right">{s.actual_record}</td>
                              <td className="py-2.5 px-2 text-right">{s.points_for.toFixed(0)}</td>
                              <td className="py-2.5 px-2 text-right text-[#9CA3AF]">
                                {s.points_against.toFixed(0)}
                              </td>
                              <td className="py-2.5 px-2 text-right font-extrabold text-emerald-400">
                                {s.playoff_odds}%
                              </td>
                              <td className={`py-2.5 pl-2 text-right font-bold ${luckInfo.colorClass}`}>
                                {luckInfo.label}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Team Schedule Dropdown Card */}
              <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider">
                      Team Schedule
                    </h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Week-by-week matchups for {scheduleTeamName || "selected team"}
                    </p>
                  </div>

                  <select
                    aria-label="Select team schedule"
                    value={scheduleTeamId ?? ""}
                    onChange={(e) => setSelectedScheduleTeamId(Number(e.target.value))}
                    className="rounded-xl px-3 py-1.5 text-xs font-bold bg-[#121417] border border-[#262B32] text-[#F9FAFB] focus:border-[#3B82F6] focus:outline-none cursor-pointer"
                  >
                    {data.teams.map((t) => (
                      <option key={t.roster_id} value={t.roster_id}>
                        {t.owner}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {selectedTeamSchedule.length === 0 ? (
                    <p className="text-xs text-[#9CA3AF] py-4">
                      No schedule matchups available for this team yet.
                    </p>
                  ) : (
                    selectedTeamSchedule.map((g, idx) => {
                      const isHome = g.home_id === scheduleTeamId;
                      const myPts = isHome ? g.home_pts : g.away_pts;
                      const oppPts = isHome ? g.away_pts : g.home_pts;
                      const oppName = isHome ? g.away_name : g.home_name;
                      const played = myPts > 0 || oppPts > 0;
                      const won = played && myPts > oppPts;
                      const lost = played && oppPts > myPts;

                      return (
                        <div
                          key={`${g.week}-${idx}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#121417] border border-[#262B32] text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-[#181B1F] text-[10px] font-extrabold text-[#60A5FA] shrink-0">
                              WK {g.week}
                            </span>
                            <span className="truncate">
                              vs <strong className="font-bold">{oppName}</strong>
                            </span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {played ? (
                              <>
                                <span className="font-bold">
                                  {myPts.toFixed(1)} – {oppPts.toFixed(1)}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                    won
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : lost
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-amber-400/15 text-amber-300"
                                  }`}
                                >
                                  {won ? "W" : lost ? "L" : "T"}
                                </span>
                              </>
                            ) : (
                              <span className="text-[11px] text-[#9CA3AF]">Upcoming</span>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>

            {/* Active Roster With Clickable Status/News & Visual Red/Yellow/Green Scales */}
            {activeTeam && (
              <section className="rounded-2xl bg-[#181B1F] border border-[#262B32] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#262B32] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider">
                      {activeTeam.owner} — Roster &amp; Scales
                    </h3>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                      Click any status badge to read player news • Red = low / hot risk, Yellow = medium / steady, Green = strong / due up
                    </p>
                  </div>
                </div>

                {inspectedPlayer && (
                  <div className="mx-5 mt-4 p-3.5 rounded-xl bg-[#121417] border border-[#3B82F6]/50 flex flex-wrap items-start justify-between gap-3 text-xs">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm">{inspectedPlayer.name}</span>
                        <span className="text-[#9CA3AF]">
                          ({inspectedPlayer.position} • {inspectedPlayer.team})
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${getStatusBadgeStyle(
                            inspectedPlayer.injury_status
                          )}`}
                        >
                          {inspectedPlayer.injury_status || "Healthy"}
                        </span>
                      </div>
                      <p className="font-bold text-[#F9FAFB]">
                        {inspectedPlayer.injury_headline}
                      </p>
                      {inspectedPlayer.injury_description && (
                        <p className="text-[#9CA3AF] leading-relaxed">
                          {inspectedPlayer.injury_description}
                        </p>
                      )}
                      {inspectedPlayer.injury_url && (
                        <a
                          href={inspectedPlayer.injury_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block text-[11px] font-bold text-[#60A5FA] hover:underline"
                        >
                          Open news article →
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspectedPlayer(null)}
                      className="px-2.5 py-1 rounded-lg bg-[#181B1F] text-[#9CA3AF] hover:text-white text-xs font-bold cursor-pointer"
                    >
                      Close ×
                    </button>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-[#262B32] text-[10px] uppercase text-[#9CA3AF]">
                      <tr>
                        <th className="py-2.5 px-4">Player</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3">Scoring Pace</th>
                        <th className="py-2.5 px-3">Scoring Luck Scale</th>
                        <th className="py-2.5 px-4">Value Scale (0–100)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#262B32]">
                      {activeTeam.players.map((p) => {
                        const tier = getValueTier(Number(p.fc_value || 0));
                        const reg = getRegressionScale(Number(p.luck_delta || 0));
                        const isInspected = inspectedPlayer?.espn_id === p.espn_id;

                        return (
                          <tr key={p.espn_id} className="hover:bg-[#121417]/50">
                            <td className="py-3 px-4 font-bold">
                              {p.name}{" "}
                              <span className="text-xs font-normal text-[#9CA3AF]">
                                {p.position} • {p.team}
                              </span>
                            </td>

                            <td className="py-3 px-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setInspectedPlayer(isInspected ? null : p)
                                }
                                className={`px-2.5 py-1 rounded-full border text-[11px] font-extrabold transition cursor-pointer ${getStatusBadgeStyle(
                                  p.injury_status
                                )}`}
                              >
                                {p.injury_status || "Healthy"} ▸
                              </button>
                            </td>

                            <td className="py-3 px-3 text-xs">
                              <div className="font-bold">
                                {Number(p.actual_ppg).toFixed(1)} PPG{" "}
                                <span className="font-normal text-[#9CA3AF]">
                                  (Exp {Number(p.expected_ppg).toFixed(1)})
                                </span>
                              </div>
                            </td>

                            <td className="py-3 px-3 min-w-[175px]">
                              <div className="space-y-1">
                                <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500">
                                  <span
                                    style={{ left: `calc(${reg.markerPct}% - 5px)` }}
                                    className="absolute -top-0.5 w-3 h-3 rounded-full bg-white border-2 border-[#0B0D0E]"
                                  />
                                </div>
                                <p className={`text-[10px] font-bold ${reg.badgeColor}`}>
                                  {reg.label}
                                </p>
                              </div>
                            </td>

                            <td className="py-3 px-4 min-w-[155px]">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-bold">
                                  <span className={tier.textColor}>{tier.label}</span>
                                  <span>{tier.score100}/100</span>
                                </div>
                                <div className="w-full h-2 rounded-full bg-[#121417] overflow-hidden">
                                  <div
                                    style={{ width: `${tier.score100}%` }}
                                    className={`h-full ${tier.barColor}`}
                                  />
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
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
          </a>{" "}
          • Standings, schedules &amp; news via ESPN &amp; nflverse
        </footer>
      </div>
    </div>
  );
}