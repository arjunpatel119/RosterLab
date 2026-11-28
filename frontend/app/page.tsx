"use client";

import { useState } from "react";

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
  season: string;
  teams: Team[];
  trades: TradeSuggestion[];
}

interface WeeklyRecap {
  league_name: string;
  week: number | null;
  recap_text: string;
}

export default function Dashboard() {
  const [leagueId, setLeagueId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [data, setData] = useState<LeagueReport | null>(null);
  const [selectedRosterId, setSelectedRosterId] = useState<number | null>(null);
  const [tradeFilterTeamId, setTradeFilterTeamId] = useState<number | "ALL">("ALL");
  const [copiedTradeKey, setCopiedTradeKey] = useState<string | null>(null);
  const [recap, setRecap] = useState<WeeklyRecap | null>(null);
  const [recapLoading, setRecapLoading] = useState(false);
  const [copiedRecap, setCopiedRecap] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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
    if (!data || !leagueId.trim()) return;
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
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  const activeTeam = data?.teams.find((t) => t.roster_id === selectedRosterId);

  const allLeaguePlayers =
    data?.teams.flatMap((t) => t.players.map((p) => ({ ...p, owner: t.owner }))) || [];
  const topBuyLows = [...allLeaguePlayers].sort((a, b) => a.luck_delta - b.luck_delta).slice(0, 4);
  const topSellHighs = [...allLeaguePlayers].sort((a, b) => b.luck_delta - a.luck_delta).slice(0, 4);

  const filteredTrades =
    data?.trades.filter(
      (t) => tradeFilterTeamId === "ALL" || t.team_a_id === tradeFilterTeamId
    ) || [];

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 md:p-10">
      <div className="max-w-6xl mx-auto space-y-8">
        <header className="border-b border-slate-800 pb-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                ESPN Fantasy · nflverse xFP &amp; All-Play Analytics
              </span>
              <h1 className="text-3xl font-bold tracking-tight mt-1">RosterLab</h1>
              <p className="text-slate-400 text-sm mt-1">
                To make sure your team doesn&apos;t end up like Jacks
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchLeague(leagueId);
              }}
              className="flex flex-wrap items-center gap-2 w-full md:w-auto"
            >
              <input
                type="text"
                placeholder="Paste ESPN League ID or URL..."
                value={leagueId}
                onChange={(e) => setLeagueId(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-emerald-500 w-full md:w-64"
              />
              <button
                type="button"
                onClick={() => setIsPrivate(!isPrivate)}
                className="border border-slate-700 hover:border-slate-500 text-slate-300 px-3 py-2 rounded-lg text-xs transition"
              >
                {isPrivate ? "Hide Cookies" : "Private League?"}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-5 py-2 rounded-lg text-sm transition disabled:opacity-50"
              >
                {loading ? "Crunching..." : "Analyze"}
              </button>
            </form>
          </div>

          {isPrivate && (
            <div className="grid md:grid-cols-2 gap-3 bg-slate-900/80 border border-slate-800 p-4 rounded-xl">
              <input
                type="text"
                placeholder="Paste espn_s2 cookie..."
                value={espnS2}
                onChange={(e) => setEspnS2(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:border-emerald-500"
              />
              <input
                type="text"
                placeholder="Paste SWID cookie (include { })..."
                value={swid}
                onChange={(e) => setSwid(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}
        </header>

        {error && (
          <div className="bg-red-950/50 border border-red-800 text-red-300 px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        {data && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">
                {data.league_name}{" "}
                <span className="text-slate-500 font-normal text-sm">({data.season} Season)</span>
              </h2>
              <button
                type="button"
                onClick={handleGenerateRecap}
                disabled={recapLoading}
                className="bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold px-4 py-2 rounded-lg text-xs transition disabled:opacity-50"
              >
                {recapLoading ? "Generating Recap..." : "Generate Weekly Recap"}
              </button>
            </div>

            {recap && (
              <section className="bg-slate-900/80 border border-sky-800/60 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-sky-400 uppercase tracking-wider">
                    Week {recap.week ?? "Latest"} League Recap
                  </h3>
                  <button
                    type="button"
                    onClick={handleCopyRecap}
                    className={`px-3 py-1 rounded border text-xs font-medium transition ${
                      copiedRecap
                        ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                        : "bg-slate-950 border-slate-700 hover:border-sky-400 text-slate-200"
                    }`}
                  >
                    {copiedRecap ? "Copied Recap!" : "Copy Recap"}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm text-slate-200 bg-slate-950/70 border border-slate-800 rounded-lg p-4 leading-relaxed">
                  {recap.recap_text}
                </pre>
              </section>
            )}

            <section className="grid md:grid-cols-2 gap-6">
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-emerald-400 uppercase tracking-wider mb-3">
                  Top League Buy-Low Targets (Unlucky Usage)
                </h3>
                <div className="space-y-2.5">
                  {topBuyLows.map((p) => (
                    <div
                      key={p.espn_id}
                      className="flex items-center justify-between bg-slate-950/60 px-3.5 py-2.5 rounded-lg border border-slate-800/80"
                    >
                      <div>
                        <p className="font-medium text-sm">
                          {p.name}{" "}
                          <span className="text-xs text-slate-400">
                            {p.position} · {p.team}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500">Rostered by {p.owner}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-emerald-400 font-mono font-semibold text-sm">
                          {p.luck_delta} pts
                        </span>
                        <p className="text-xs text-slate-400">
                          {p.actual_pts} act / {p.expected_pts} xFP
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-amber-400 uppercase tracking-wider mb-3">
                  Top Sell-High Regression Risks (TD / Big-Play Luck)
                </h3>
                <div className="space-y-2.5">
                  {topSellHighs.map((p) => (
                    <div
                      key={p.espn_id}
                      className="flex items-center justify-between bg-slate-950/60 px-3.5 py-2.5 rounded-lg border border-slate-800/80"
                    >
                      <div>
                        <p className="font-medium text-sm">
                          {p.name}{" "}
                          <span className="text-xs text-slate-400">
                            {p.position} · {p.team}
                          </span>
                        </p>
                        <p className="text-xs text-slate-500">Rostered by {p.owner}</p>
                      </div>
                      <div className="text-right">
                        <span className="text-amber-400 font-mono font-semibold text-sm">
                          +{p.luck_delta} pts
                        </span>
                        <p className="text-xs text-slate-400">
                          {p.actual_pts} act / {p.expected_pts} xFP
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-sky-400 uppercase tracking-wider">
                    Trade Suggestions (Sell-High for Buy-Low)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Swaps within 3.0 actual PPG that gain at least +2.0 Expected PPG (xFP/G).
                  </p>
                </div>

                <select
                  value={tradeFilterTeamId}
                  onChange={(e) =>
                    setTradeFilterTeamId(e.target.value === "ALL" ? "ALL" : Number(e.target.value))
                  }
                  className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="ALL">All League Trades ({data.trades.length})</option>
                  {data.teams.map((t) => (
                    <option key={t.roster_id} value={t.roster_id}>
                      Filter: {t.owner}
                    </option>
                  ))}
                </select>
              </div>

              {filteredTrades.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  No qualifying 1-for-1 buy-low/sell-high swaps found for this selection.
                </p>
              ) : (
                <div className="grid md:grid-cols-2 gap-4">
                  {filteredTrades.map((trade, idx) => {
                    const cardKey = `${trade.give_player.espn_id}-${trade.get_player.espn_id}-${idx}`;
                    const isCopied = copiedTradeKey === cardKey;

                    return (
                      <div
                        key={cardKey}
                        className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-400 font-medium truncate max-w-[55%]">
                            {trade.team_a_owner} &harr; {trade.team_b_owner}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="bg-emerald-950 text-emerald-400 border border-emerald-800/70 px-2 py-0.5 rounded font-mono font-semibold">
                              +{trade.net_xfp_gain} xFP/G
                            </span>
                            <button
                              type="button"
                              onClick={() => copyTradePitch(trade, cardKey)}
                              className={`px-2.5 py-0.5 rounded border text-[11px] font-medium transition ${
                                isCopied
                                  ? "bg-sky-500/20 border-sky-400 text-sky-300"
                                  : "bg-slate-900 border-slate-700 hover:border-sky-500 text-slate-200"
                              }`}
                            >
                              {isCopied ? "Copied!" : "Copy Trade Pitch"}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div className="bg-slate-900/90 border border-amber-900/40 rounded-lg p-2.5">
                            <span className="text-[10px] uppercase tracking-wider text-amber-400 font-semibold">
                              Send (Sell High)
                            </span>
                            <p className="font-semibold text-sm text-slate-100 mt-0.5">
                              {trade.give_player.name}
                            </p>
                            <p className="text-slate-400 mt-0.5">
                              {trade.give_player.position} · {trade.give_player.actual_ppg} PPG
                            </p>
                            <p className="text-amber-400/90 font-mono text-[11px] mt-0.5">
                              {trade.give_player.expected_ppg} xFP/G
                            </p>
                          </div>

                          <div className="bg-slate-900/90 border border-emerald-900/40 rounded-lg p-2.5">
                            <span className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold">
                              Receive (Buy Low)
                            </span>
                            <p className="font-semibold text-sm text-slate-100 mt-0.5">
                              {trade.get_player.name}
                            </p>
                            <p className="text-slate-400 mt-0.5">
                              {trade.get_player.position} · {trade.get_player.actual_ppg} PPG
                            </p>
                            <p className="text-emerald-400 font-mono text-[11px] mt-0.5">
                              {trade.get_player.expected_ppg} xFP/G
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-slate-900/70 border border-slate-800 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4">
                Schedule Luck &amp; All-Play Standings (Click a Manager to Inspect Roster)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="pb-2.5">Manager</th>
                      <th className="pb-2.5">Actual Record</th>
                      <th className="pb-2.5">All-Play Record</th>
                      <th className="pb-2.5 text-right">Schedule Luck</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {data.teams.map((team) => {
                      const isSelected = team.roster_id === selectedRosterId;
                      return (
                        <tr
                          key={team.roster_id}
                          onClick={() => setSelectedRosterId(team.roster_id)}
                          className={`cursor-pointer transition ${
                            isSelected ? "bg-emerald-950/30" : "hover:bg-slate-800/40"
                          }`}
                        >
                          <td className="py-3 font-medium">{team.owner}</td>
                          <td className="py-3 font-mono">{team.actual_record}</td>
                          <td className="py-3 font-mono text-slate-300">{team.all_play_record}</td>
                          <td className="py-3 text-right font-mono font-semibold">
                            <span
                              className={
                                team.schedule_luck > 0.5
                                  ? "text-amber-400"
                                  : team.schedule_luck < -0.5
                                  ? "text-emerald-400"
                                  : "text-slate-400"
                              }
                            >
                              {team.schedule_luck > 0 ? `+${team.schedule_luck}` : team.schedule_luck} W
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {activeTeam && (
              <section className="bg-slate-900/70 border border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-4">
                  {activeTeam.owner}&apos;s Roster Efficiency Breakdown
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="pb-2.5">Player</th>
                        <th className="pb-2.5">Pos</th>
                        <th className="pb-2.5 text-right">Games</th>
                        <th className="pb-2.5 text-right">Air Yards</th>
                        <th className="pb-2.5 text-right">Actual Pts</th>
                        <th className="pb-2.5 text-right">Expected (xFP)</th>
                        <th className="pb-2.5 text-right">Luck Delta</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {activeTeam.players.map((p) => (
                        <tr key={p.espn_id} className="hover:bg-slate-800/30">
                          <td className="py-2.5 font-medium">
                            {p.name} <span className="text-xs text-slate-500">{p.team}</span>
                          </td>
                          <td className="py-2.5 text-slate-400">{p.position}</td>
                          <td className="py-2.5 text-right font-mono">{p.games}</td>
                          <td className="py-2.5 text-right font-mono text-slate-300">{p.air_yards}</td>
                          <td className="py-2.5 text-right font-mono">{p.actual_pts}</td>
                          <td className="py-2.5 text-right font-mono text-slate-300">
                            {p.expected_pts}
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold">
                            <span
                              className={
                                p.luck_delta < -5
                                  ? "text-emerald-400"
                                  : p.luck_delta > 5
                                  ? "text-amber-400"
                                  : "text-slate-400"
                              }
                            >
                              {p.luck_delta > 0 ? `+${p.luck_delta}` : p.luck_delta}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}