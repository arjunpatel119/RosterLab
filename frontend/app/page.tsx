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

interface LeagueReport {
  league_name: string;
  week: number;
  season: string;
  teams: Team[];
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

export default function Dashboard() {
  const [leagueId, setLeagueId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [data, setData] = useState<LeagueReport | null>(null);
  const [selectedRosterId, setSelectedRosterId] = useState<number | null>(null);
  const [tradeStyleFilter, setTradeStyleFilter] = useState<"ALL" | "1-for-1" | "PACKAGE">("ALL");
  const [copiedTradeKey, setCopiedTradeKey] = useState<string | null>(null);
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
    return params.toString() ? `?${params.toString()}` : "";
  }

  async function copyTradePitch(trade: TradeSuggestion, key: string) {
    const giveList = trade.give_players?.length ? trade.give_players : [trade.give_player];
    const getList = trade.get_players?.length ? trade.get_players : [trade.get_player];

    const giveSummary = giveList
      .map((p) => `${p.name} (${p.position}, ${p.actual_ppg} PPG / ${p.expected_ppg} xFP/G)`)
      .join(" + ");
    const getSummary = getList
      .map((p) => `${p.name} (${p.position}, ${p.actual_ppg} PPG / ${p.expected_ppg} xFP/G)`)
      .join(" + ");

    const pitch = [
      `Trade pitch for ${trade.team_b_owner}: my ${giveSummary} for your ${getSummary}.`,
      `Net expected-points edge is ${trade.net_xfp_gain >= 0 ? "+" : ""}${trade.net_xfp_gain.toFixed(1)} xFP/G.`,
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
        setSelectedRosterId(json.teams[0].roster_id);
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

  return (
    <div className="min-h-screen bg-[#0B0D0E] text-[#F9FAFB] p-4 sm:p-8 tabular-nums">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262B32]">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Roster<span className="text-[#3B82F6]">Lab</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#9CA3AF]">
              Expected fantasy points, luck regression, trade finder, and weekly recaps
            </p>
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
            <span>
              Waking up the backend server (~30–60s on first load)...
            </span>
          </div>
        )}

        {error && (
          <div className="bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#EF4444] px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {data && (
          <>
            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#60A5FA]">
                    League Overview
                  </span>
                  <h2 className="text-xl font-black mt-0.5">{data.league_name}</h2>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Season {data.season} • Week {data.week} • {data.teams.length} Teams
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
                <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-[#262B32]">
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

            {activeTeam && (
              <section className="rounded-2xl bg-[#181B1F] border border-[#262B32] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#262B32] flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">
                    {activeTeam.owner} — Expected vs. Actual
                  </h3>
                  <span className="text-[11px] font-semibold text-[#9CA3AF]">xFP / PPG</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-[#262B32] text-[11px] uppercase text-[#9CA3AF]">
                      <tr>
                        <th className="py-2.5 px-4">Player</th>
                        <th className="py-2.5 px-3">Pos</th>
                        <th className="py-2.5 px-3 text-right">Actual</th>
                        <th className="py-2.5 px-3 text-right">xFP</th>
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
                            {p.actual_pts.toFixed(1)}
                          </td>
                          <td className="py-3 px-3 text-right text-[#9CA3AF]">
                            {p.expected_pts.toFixed(1)}
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-extrabold ${
                              p.luck_delta < 0 ? "text-[#60A5FA]" : "text-[#EF4444]"
                            }`}
                          >
                            {p.luck_delta > 0 ? "+" : ""}
                            {p.luck_delta.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="p-5 rounded-2xl bg-[#181B1F] border border-[#262B32] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider">
                    Best Trades {activeTeam ? `for ${activeTeam.owner}` : ""}
                  </h3>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Ranked 1-for-1 swaps and 2-for-1 / 1-for-2 packages based on xFP usage value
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
                  No trades match that filter—switch to All Deals to see every package for this team.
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
                              {trade.net_xfp_gain >= 0 ? "+" : ""}
                              {trade.net_xfp_gain.toFixed(1)} xFP/G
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

                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[11px] text-[#9CA3AF]">
                            PPG Δ {trade.box_score_diff.toFixed(1)}
                          </span>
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
      </div>
    </div>
  );
}