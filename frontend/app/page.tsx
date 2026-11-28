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
  team_a_id: number;
  team_a_owner: string;
  give_player: Player;
  team_b_id: number;
  team_b_owner: string;
  get_player: Player;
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

const STARTER_REPORT: LeagueReport = {
  league_name: "Sample Fantasy League",
  week: 12,
  season: "2026",
  teams: [
    {
      roster_id: 1,
      owner: "Jordan Taylor",
      actual_record: "7-4",
      all_play_record: "7-4-0",
      schedule_luck: 0.4,
      players: [
        {
          espn_id: "p-1",
          name: "J. Allen",
          position: "QB",
          team: "BUF",
          actual_pts: 248.6,
          expected_pts: 239.2,
          actual_ppg: 22.6,
          expected_ppg: 21.7,
          air_yards: 1840,
          games: 11,
          luck_delta: 9.4,
          luck_delta_ppg: 0.9,
        },
        {
          espn_id: "p-2",
          name: "J. Gibbs",
          position: "RB",
          team: "DET",
          actual_pts: 219.4,
          expected_pts: 196.8,
          actual_ppg: 19.9,
          expected_ppg: 17.9,
          air_yards: 410,
          games: 11,
          luck_delta: 22.6,
          luck_delta_ppg: 2.0,
        },
        {
          espn_id: "p-3",
          name: "C. Olave",
          position: "WR",
          team: "NO",
          actual_pts: 158.8,
          expected_pts: 171.2,
          actual_ppg: 14.4,
          expected_ppg: 15.6,
          air_yards: 1410,
          games: 11,
          luck_delta: -12.4,
          luck_delta_ppg: -1.2,
        },
      ],
    },
    {
      roster_id: 2,
      owner: "Alex Morgan",
      actual_record: "5-6",
      all_play_record: "6-5-0",
      schedule_luck: -0.7,
      players: [
        {
          espn_id: "p-4",
          name: "T. McMillan",
          position: "WR",
          team: "CAR",
          actual_pts: 152.0,
          expected_pts: 163.4,
          actual_ppg: 13.8,
          expected_ppg: 14.9,
          air_yards: 1340,
          games: 11,
          luck_delta: -11.4,
          luck_delta_ppg: -1.1,
        },
        {
          espn_id: "p-5",
          name: "T. Etienne",
          position: "RB",
          team: "JAX",
          actual_pts: 147.6,
          expected_pts: 155.4,
          actual_ppg: 13.4,
          expected_ppg: 14.1,
          air_yards: 460,
          games: 11,
          luck_delta: -7.8,
          luck_delta_ppg: -0.7,
        },
      ],
    },
  ],
  trades: [
    {
      team_a_id: 1,
      team_a_owner: "Jordan Taylor",
      give_player: {
        espn_id: "p-2",
        name: "J. Gibbs",
        position: "RB",
        team: "DET",
        actual_pts: 219.4,
        expected_pts: 196.8,
        actual_ppg: 19.9,
        expected_ppg: 17.9,
        air_yards: 410,
        games: 11,
        luck_delta: 22.6,
        luck_delta_ppg: 2.0,
      },
      team_b_id: 2,
      team_b_owner: "Alex Morgan",
      get_player: {
        espn_id: "p-4",
        name: "T. McMillan",
        position: "WR",
        team: "CAR",
        actual_pts: 152.0,
        expected_pts: 163.4,
        actual_ppg: 13.8,
        expected_ppg: 14.9,
        air_yards: 1340,
        games: 11,
        luck_delta: -11.4,
        luck_delta_ppg: -1.1,
      },
      box_score_diff: 2.1,
      net_xfp_gain: 2.4,
      same_position: false,
    },
  ],
};

export default function Dashboard() {
  const [darkMode, setDarkMode] = useState(false);
  const [leagueId, setLeagueId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [data, setData] = useState<LeagueReport>(STARTER_REPORT);
  const [selectedRosterId, setSelectedRosterId] = useState<number>(1);
  const [tradeFilterTeamId, setTradeFilterTeamId] = useState<number | "ALL">("ALL");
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
    const pitch = [
      `Trade pitch for ${trade.team_b_owner}: my ${trade.give_player.name} (${trade.give_player.position}, ${trade.give_player.actual_ppg} PPG / ${trade.give_player.expected_ppg} xFP/G) for your ${trade.get_player.name} (${trade.get_player.position}, ${trade.get_player.actual_ppg} PPG / ${trade.get_player.expected_ppg} xFP/G).`,
      `Box-score PPG is nearly identical (${trade.give_player.actual_ppg} vs ${trade.get_player.actual_ppg}), while ${trade.get_player.name} has a +${trade.net_xfp_gain} xFP/G usage edge.`,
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
      setTradeFilterTeamId("ALL");
      if (json.teams.length > 0) {
        setSelectedRosterId(json.teams[0].roster_id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to connect to backend");
    } finally {
      setLoading(false);
    }
  }

  const activeTeam = useMemo(
    () => data.teams.find((t) => t.roster_id === selectedRosterId) || data.teams[0],
    [data.teams, selectedRosterId]
  );

  const filteredTrades = useMemo(
    () =>
      data.trades.filter(
        (t) => tradeFilterTeamId === "ALL" || t.team_a_id === tradeFilterTeamId
      ),
    [data.trades, tradeFilterTeamId]
  );

  const shellBg = darkMode ? "bg-[#0B0D0E] text-[#F9FAFB]" : "bg-[#F3F4F6] text-[#111827]";
  const cardCls = darkMode
    ? "bg-[#181B1F] border-[#262B32]"
    : "bg-[#FFFFFF] border-[#E5E7EB]";
  const mutedCls = darkMode ? "text-[#9CA3AF]" : "text-[#6B7280]";
  const dividerCls = darkMode ? "border-[#262B32]" : "border-[#E5E7EB]";
  const inputCls = darkMode
    ? "bg-[#121417] border-[#262B32] text-[#F9FAFB] placeholder-[#6B7280] focus:border-[#22C55E]"
    : "bg-[#F9FAFB] border-[#E5E7EB] text-[#111827] placeholder-[#6B7280] focus:border-[#16A34A]";

  return (
    <div className={`min-h-screen ${shellBg} p-4 sm:p-8 tabular-nums transition-colors duration-150`}>
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Header + Light/Dark Toggle */}
        <header className={`flex flex-wrap items-center justify-between gap-4 pb-4 border-b ${dividerCls}`}>
          <div>
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#16A34A] dark:bg-[#22C55E]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#16A34A] dark:text-[#22C55E]">
                ESPN-Style Telemetry
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight mt-0.5">
              Roster<span className="text-[#16A34A] dark:text-[#22C55E]">Lab</span>
            </h1>
            <p className={`text-xs sm:text-sm ${mutedCls}`}>
              Expected fantasy points, luck regression, trade finder, and weekly recaps
            </p>
          </div>

          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            className={`px-3.5 py-2 rounded-full text-xs font-bold border transition cursor-pointer ${cardCls}`}
          >
            {darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          </button>
        </header>

        {/* League Lookup Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchLeague(leagueId);
          }}
          className={`flex flex-col sm:flex-row gap-3 p-3.5 rounded-2xl border ${cardCls}`}
        >
          <input
            type="text"
            placeholder="Paste ESPN League ID or full ESPN URL..."
            value={leagueId}
            onChange={(e) => setLeagueId(e.target.value)}
            className={`flex-1 rounded-xl px-4 py-2.5 text-sm border focus:outline-none ${inputCls}`}
          />
          <button
            type="button"
            onClick={() => setIsPrivate((prev) => !prev)}
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${cardCls} ${mutedCls}`}
          >
            {isPrivate ? "Hide Cookies" : "Private League?"}
          </button>
          <button
            type="submit"
            disabled={isRequestActive}
            className="bg-[#16A34A] dark:bg-[#22C55E] hover:opacity-90 disabled:opacity-50 text-white dark:text-[#0B0D0E] font-bold px-6 py-2.5 rounded-xl text-sm transition cursor-pointer"
          >
            {loading ? "Crunching..." : "Analyze"}
          </button>
        </form>

        {isPrivate && (
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl border ${cardCls}`}>
            <input
              type="text"
              placeholder="espn_s2 cookie..."
              value={espnS2}
              onChange={(e) => setEspnS2(e.target.value)}
              className={`rounded-xl px-3.5 py-2 text-xs font-mono border focus:outline-none ${inputCls}`}
            />
            <input
              type="text"
              placeholder="SWID cookie { ... }..."
              value={swid}
              onChange={(e) => setSwid(e.target.value)}
              className={`rounded-xl px-3.5 py-2 text-xs font-mono border focus:outline-none ${inputCls}`}
            />
          </div>
        )}

        {wakingUpRender && (
          <div className="bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
            <span>
              Waking up the backend server (~30–60s on first load while nflverse stats initialize)...
            </span>
          </div>
        )}

        {error && (
          <div className="bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#DC2626] dark:text-[#EF4444] px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {/* League Overview + Team Selector */}
        <section className={`p-5 rounded-2xl border ${cardCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className={`text-[11px] font-bold uppercase tracking-wider ${mutedCls}`}>
                League Overview
              </span>
              <h2 className="text-xl font-black mt-0.5">{data.league_name}</h2>
              <p className={`text-xs mt-0.5 ${mutedCls}`}>
                Season {data.season} • Week {data.week} • {data.teams.length} Teams
              </p>
            </div>

            {data.teams.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="team-select" className={`text-xs font-semibold ${mutedCls}`}>
                  Team:
                </label>
                <select
                  id="team-select"
                  value={activeTeam?.roster_id ?? 1}
                  onChange={(e) => setSelectedRosterId(Number(e.target.value))}
                  className={`rounded-xl px-3 py-2 text-xs sm:text-sm font-bold border focus:outline-none ${inputCls}`}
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
            <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-dashed border-inherit">
              <div>
                <p className={`text-[11px] font-bold uppercase ${mutedCls}`}>Actual Record</p>
                <p className="text-lg font-black mt-0.5">{activeTeam.actual_record}</p>
              </div>
              <div>
                <p className={`text-[11px] font-bold uppercase ${mutedCls}`}>All-Play</p>
                <p className="text-lg font-black mt-0.5">{activeTeam.all_play_record}</p>
              </div>
              <div>
                <p className={`text-[11px] font-bold uppercase ${mutedCls}`}>Schedule Luck</p>
                <p
                  className={`text-lg font-black mt-0.5 ${
                    activeTeam.schedule_luck >= 0
                      ? "text-[#16A34A] dark:text-[#22C55E]"
                      : "text-[#DC2626] dark:text-[#EF4444]"
                  }`}
                >
                  {activeTeam.schedule_luck >= 0 ? "+" : ""}
                  {activeTeam.schedule_luck.toFixed(1)}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Roster xFP vs Actual Table */}
        {activeTeam && (
          <section className={`rounded-2xl border overflow-hidden ${cardCls}`}>
            <div className={`px-5 py-3.5 border-b ${dividerCls} flex items-center justify-between`}>
              <h3 className="text-xs font-extrabold uppercase tracking-wider">
                {activeTeam.owner} — Expected vs. Actual
              </h3>
              <span className={`text-[11px] font-semibold ${mutedCls}`}>xFP / PPG</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className={`border-b text-[11px] uppercase ${dividerCls} ${mutedCls}`}>
                  <tr>
                    <th className="py-2.5 px-4">Player</th>
                    <th className="py-2.5 px-3">Pos</th>
                    <th className="py-2.5 px-3 text-right">Actual</th>
                    <th className="py-2.5 px-3 text-right">xFP</th>
                    <th className="py-2.5 px-3 text-right">Luck Δ</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${dividerCls}`}>
                  {activeTeam.players.map((p) => (
                    <tr key={p.espn_id}>
                      <td className="py-3 px-4 font-bold">
                        {p.name}{" "}
                        <span className={`text-xs font-normal ${mutedCls}`}>{p.team}</span>
                      </td>
                      <td className={`py-3 px-3 text-xs font-semibold ${mutedCls}`}>
                        {p.position}
                      </td>
                      <td className="py-3 px-3 text-right font-bold">
                        {p.actual_pts.toFixed(1)}
                      </td>
                      <td className={`py-3 px-3 text-right ${mutedCls}`}>
                        {p.expected_pts.toFixed(1)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-extrabold ${
                          p.luck_delta < 0
                            ? "text-[#16A34A] dark:text-[#22C55E]"
                            : "text-[#DC2626] dark:text-[#EF4444]"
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

        {/* Buy-Low / Sell-High Trade Finder */}
        <section className={`p-5 rounded-2xl border space-y-4 ${cardCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider">
                Buy-Low / Sell-High Trade Finder
              </h3>
              <p className={`text-xs mt-0.5 ${mutedCls}`}>
                Players underperforming expected points with strong underlying usage
              </p>
            </div>

            <select
              aria-label="Filter Trades by Team"
              value={tradeFilterTeamId}
              onChange={(e) =>
                setTradeFilterTeamId(
                  e.target.value === "ALL" ? "ALL" : Number(e.target.value)
                )
              }
              className={`rounded-xl px-3 py-1.5 text-xs font-bold border focus:outline-none ${inputCls}`}
            >
              <option value="ALL">All Teams</option>
              {data.teams.map((t) => (
                <option key={t.roster_id} value={t.roster_id}>
                  {t.owner}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredTrades.map((trade, i) => {
              const key = `${trade.give_player.espn_id}-${trade.get_player.espn_id}-${i}`;
              return (
                <div
                  key={key}
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    darkMode ? "bg-[#121417] border-[#262B32]" : "bg-[#F9FAFB] border-[#ECEEF2]"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${mutedCls}`}>
                      {trade.team_a_owner} ↔ {trade.team_b_owner}
                    </span>
                    <span className="font-extrabold text-[#16A34A] dark:text-[#22C55E]">
                      +{trade.net_xfp_gain.toFixed(1)} xFP/G
                    </span>
                  </div>

                  <p className="text-sm font-bold">
                    Give <span className="text-[#DC2626] dark:text-[#EF4444]">{trade.give_player.name}</span>{" "}
                    ({trade.give_player.position}) → Get{" "}
                    <span className="text-[#16A34A] dark:text-[#22C55E]">{trade.get_player.name}</span>{" "}
                    ({trade.get_player.position})
                  </p>

                  <button
                    type="button"
                    onClick={() => copyTradePitch(trade, key)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#2563EB] text-white hover:opacity-90 transition cursor-pointer"
                  >
                    {copiedTradeKey === key ? "Copied Trade Pitch!" : "Copy Trade Pitch"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Weekly Recap */}
        <section className={`p-5 rounded-2xl border space-y-3 ${cardCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Weekly Recap</h3>
              <p className={`text-xs mt-0.5 ${mutedCls}`}>
                Generate a shareable summary of the latest week&apos;s matchups and luck swings
              </p>
            </div>
            <div className="flex items-center gap-2">
              {recap && (
                <button
                  type="button"
                  onClick={handleCopyRecap}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${cardCls}`}
                >
                  {copiedRecap ? "Copied" : "Copy"}
                </button>
              )}
              <button
                type="button"
                onClick={handleGenerateRecap}
                disabled={!leagueId.trim() || isRequestActive}
                className="px-4 py-1.5 rounded-full text-xs font-bold bg-[#2563EB] text-white disabled:opacity-50 cursor-pointer"
              >
                {recapLoading ? "Generating..." : "Generate Recap"}
              </button>
            </div>
          </div>

          {recap && (
            <div
              className={`p-3.5 rounded-xl border text-xs sm:text-sm whitespace-pre-wrap leading-relaxed ${
                darkMode ? "bg-[#121417] border-[#262B32]" : "bg-[#F9FAFB] border-[#ECEEF2]"
              }`}
            >
              {recap.recap_text}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}