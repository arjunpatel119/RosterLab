"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

type PrimaryTab = "HOME" | "ROSTER" | "MATCHUP" | "PLAYERS" | "LEAGUE";
type LeagueSubTab = "Standings" | "Scoreboard" | "Playoffs";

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
  slot?: string;
  statusTag?: "DOUB" | "OUT" | "IR" | "QUES";
  gameStatus?: string;
  statLine?: string;
  rostPct?: number;
  rostDelta?: number;
  projectedGamePts?: number;
  actualGamePts?: number | null;
  weatherIcon?: "indoor" | "snow" | "wind";
  fieldBadge?: "redzone" | "onfield";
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
  teamName: string;
  owner: string;
  actual_record: string;
  all_play_record: string;
  streak?: string;
  winProb: number;
  liveScore: number;
  projectedScore: number;
  yetToPlay: number;
  inPlay: number;
  division: string;
  winPct: string;
  gb: string;
  rank: number;
  clinched?: string;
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

interface PlaylistItem {
  id: string;
  duration: string;
  isNew: boolean;
  playerName: string;
  caption: string;
  accentFrom: string;
  accentTo: string;
}

const INITIAL_LEAGUE_DATA: LeagueReport = {
  league_name: "GRIDIRON ANALYTICS LEAGUE",
  week: 12,
  season: "2026",
  teams: [
    {
      roster_id: 1,
      teamName: "Gridiron Club",
      owner: "Jordan Taylor",
      actual_record: "7-4",
      all_play_record: "7-4-0",
      streak: "L1",
      winProb: 75,
      liveScore: 80.44,
      projectedScore: 144.04,
      yetToPlay: 5,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".636",
      gb: "-",
      rank: 1,
      schedule_luck: 0.4,
      players: [
        {
          espn_id: "p-allen",
          name: "J. Allen",
          position: "QB",
          team: "BUF",
          slot: "QB",
          actual_pts: 248.6,
          expected_pts: 239.2,
          actual_ppg: 22.6,
          expected_ppg: 21.7,
          air_yards: 1840,
          games: 11,
          luck_delta: 9.4,
          luck_delta_ppg: 0.9,
          gameStatus: "KC 13-10 Final (3rd)",
          statLine: "81 YDS, 2 INT",
          rostPct: 99.9,
          rostDelta: 0.1,
          projectedGamePts: 18.06,
          actualGamePts: 3.54,
          weatherIcon: "wind",
        },
        {
          espn_id: "p-gibbs",
          name: "J. Gibbs",
          position: "RB",
          team: "DET",
          slot: "RB",
          actual_pts: 219.4,
          expected_pts: 196.8,
          actual_ppg: 19.9,
          expected_ppg: 17.9,
          air_yards: 410,
          games: 11,
          luck_delta: 22.6,
          luck_delta_ppg: 2.0,
          gameStatus: "CHI 35-39 Final (10th)",
          statLine: "205 YDS, 3 TD",
          rostPct: 99.8,
          rostDelta: 0.2,
          projectedGamePts: 25.61,
          actualGamePts: 48.2,
          fieldBadge: "redzone",
        },
        {
          espn_id: "p-swift",
          name: "D. Swift",
          position: "RB",
          team: "CHI",
          slot: "RB",
          actual_pts: 164.2,
          expected_pts: 173.5,
          actual_ppg: 14.9,
          expected_ppg: 15.8,
          air_yards: 320,
          games: 11,
          luck_delta: -9.3,
          luck_delta_ppg: -0.9,
          gameStatus: "@DET 39-35 Final (6th)",
          statLine: "65 YDS, TD",
          rostPct: 96.4,
          rostDelta: 1.8,
          projectedGamePts: 14.03,
          actualGamePts: 29.2,
          fieldBadge: "onfield",
        },
        {
          espn_id: "p-jsn",
          name: "J. Smith-Njigba",
          position: "WR",
          team: "SEA",
          slot: "WR",
          actual_pts: 188.5,
          expected_pts: 197.9,
          actual_ppg: 17.1,
          expected_ppg: 18.0,
          air_yards: 1290,
          games: 11,
          luck_delta: -9.4,
          luck_delta_ppg: -0.9,
          gameStatus: "Sun 4:25 PM @SF (24th)",
          statLine: "100% Rost · 91% Start",
          rostPct: 100.0,
          rostDelta: 0.0,
          projectedGamePts: 21.6,
          actualGamePts: null,
        },
        {
          espn_id: "p-williams",
          name: "A. Williams",
          position: "WR",
          team: "WAS",
          slot: "WR",
          actual_pts: 118.4,
          expected_pts: 129.0,
          actual_ppg: 10.8,
          expected_ppg: 11.7,
          air_yards: 980,
          games: 11,
          luck_delta: -10.6,
          luck_delta_ppg: -0.9,
          gameStatus: "Sun 4:25 PM @ARI (21st)",
          statLine: "57% Rost · 27% Start",
          rostPct: 57.0,
          rostDelta: 3.1,
          projectedGamePts: 11.53,
          actualGamePts: null,
          fieldBadge: "onfield",
        },
        {
          espn_id: "p-loveland",
          name: "C. Loveland",
          position: "TE",
          team: "CHI",
          slot: "TE",
          statusTag: "DOUB",
          actual_pts: 92.3,
          expected_pts: 104.8,
          actual_ppg: 8.4,
          expected_ppg: 9.5,
          air_yards: 745,
          games: 11,
          luck_delta: -12.5,
          luck_delta_ppg: -1.1,
          gameStatus: "@DET 39-35 Final (32nd)",
          statLine: "1 REC, 5 YDS",
          rostPct: 64.2,
          rostDelta: -1.4,
          projectedGamePts: 10.5,
          actualGamePts: -0.5,
          fieldBadge: "redzone",
        },
        {
          espn_id: "p-hampton",
          name: "O. Hampton",
          position: "RB",
          team: "LAC",
          slot: "FLX",
          actual_pts: 132.1,
          expected_pts: 141.6,
          actual_ppg: 12.0,
          expected_ppg: 12.9,
          air_yards: 290,
          games: 11,
          luck_delta: -9.5,
          luck_delta_ppg: -0.9,
          gameStatus: "NE Sun 4:05 PM",
          statLine: "78% Rost · 62% Start",
          rostPct: 78.0,
          rostDelta: 2.2,
          projectedGamePts: 12.72,
          actualGamePts: null,
        },
        {
          espn_id: "p-jags-dst",
          name: "Jaguars D/ST",
          position: "D/ST",
          team: "JAX",
          slot: "D/ST",
          actual_pts: 109.0,
          expected_pts: 102.0,
          actual_ppg: 9.9,
          expected_ppg: 9.3,
          air_yards: 0,
          games: 11,
          luck_delta: 7.0,
          luck_delta_ppg: 0.6,
          gameStatus: "@TEN Sun 1:00 PM",
          statLine: "31% Rost · 24% Start",
          rostPct: 31.0,
          rostDelta: 1.9,
          projectedGamePts: 11.4,
          actualGamePts: null,
        },
        {
          espn_id: "p-olave-be",
          name: "C. Olave",
          position: "WR",
          team: "NO",
          slot: "BE",
          actual_pts: 158.8,
          expected_pts: 171.2,
          actual_ppg: 14.4,
          expected_ppg: 15.6,
          air_yards: 1410,
          games: 11,
          luck_delta: -12.4,
          luck_delta_ppg: -1.2,
          gameStatus: "ATL Sun 1:00 PM",
          statLine: "95% Rost · 82% Start",
          rostPct: 95.0,
          rostDelta: 0.6,
          projectedGamePts: 15.8,
          actualGamePts: null,
        },
        {
          espn_id: "p-etienne-be",
          name: "T. Etienne",
          position: "RB",
          team: "JAX",
          slot: "BE",
          actual_pts: 147.6,
          expected_pts: 155.4,
          actual_ppg: 13.4,
          expected_ppg: 14.1,
          air_yards: 460,
          games: 11,
          luck_delta: -7.8,
          luck_delta_ppg: -0.7,
          gameStatus: "@TEN Sun 1:00 PM",
          statLine: "91% Rost · 74% Start",
          rostPct: 91.0,
          rostDelta: 1.1,
          projectedGamePts: 13.9,
          actualGamePts: null,
        },
      ],
    },
    {
      roster_id: 2,
      teamName: "Apex Hustlers",
      owner: "Alex Morgan",
      actual_record: "2-9",
      all_play_record: "3-8-0",
      streak: "L5",
      winProb: 25,
      liveScore: 85.66,
      projectedScore: 121.21,
      yetToPlay: 3,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".182",
      gb: "5",
      rank: 10,
      clinched: "e",
      schedule_luck: -1.2,
      players: [
        {
          espn_id: "p-mahomes",
          name: "P. Mahomes",
          position: "QB",
          team: "KC",
          slot: "QB",
          actual_pts: 234.1,
          expected_pts: 226.4,
          actual_ppg: 21.3,
          expected_ppg: 20.6,
          air_yards: 1790,
          games: 11,
          luck_delta: 7.7,
          luck_delta_ppg: 0.7,
          gameStatus: "@BUF 10-13 Final",
          statLine: "174 YDS",
          rostPct: 99.7,
          rostDelta: 0.0,
          projectedGamePts: 17.59,
          actualGamePts: 7.16,
          weatherIcon: "wind",
        },
        {
          espn_id: "p-corum",
          name: "B. Corum",
          position: "RB",
          team: "LAR",
          slot: "RB",
          actual_pts: 142.8,
          expected_pts: 128.1,
          actual_ppg: 13.0,
          expected_ppg: 11.6,
          air_yards: 215,
          games: 11,
          luck_delta: 14.7,
          luck_delta_ppg: 1.4,
          gameStatus: "GB 26-13 Final",
          statLine: "184 YDS, TD",
          rostPct: 68.5,
          rostDelta: 4.8,
          projectedGamePts: 13.82,
          actualGamePts: 28.5,
        },
        {
          espn_id: "p-sampson",
          name: "D. Sampson",
          position: "RB",
          team: "CLE",
          slot: "RB",
          actual_pts: 104.5,
          expected_pts: 112.0,
          actual_ppg: 9.5,
          expected_ppg: 10.2,
          air_yards: 260,
          games: 11,
          luck_delta: -7.5,
          luck_delta_ppg: -0.7,
          gameStatus: "LV Sun 8:20 PM",
          statLine: "44% Rost · 29% Start",
          rostPct: 44.0,
          rostDelta: 2.7,
          projectedGamePts: 11.59,
          actualGamePts: null,
        },
        {
          espn_id: "p-mcmillan",
          name: "T. McMillan",
          position: "WR",
          team: "CAR",
          slot: "WR",
          statusTag: "QUES",
          actual_pts: 152.0,
          expected_pts: 163.4,
          actual_ppg: 13.8,
          expected_ppg: 14.9,
          air_yards: 1340,
          games: 11,
          luck_delta: -11.4,
          luck_delta_ppg: -1.1,
          gameStatus: "@TB Mon 8:15 PM",
          statLine: "88% Rost · 76% Start",
          rostPct: 88.0,
          rostDelta: 1.5,
          projectedGamePts: 13.38,
          actualGamePts: null,
        },
        {
          espn_id: "p-douglas",
          name: "C. Douglas",
          position: "WR",
          team: "NE",
          slot: "WR",
          actual_pts: 112.6,
          expected_pts: 119.2,
          actual_ppg: 10.2,
          expected_ppg: 10.8,
          air_yards: 910,
          games: 11,
          luck_delta: -6.6,
          luck_delta_ppg: -0.6,
          gameStatus: "NYJ Sun 1:00 PM",
          statLine: "51% Rost · 35% Start",
          rostPct: 51.0,
          rostDelta: 0.9,
          projectedGamePts: 10.58,
          actualGamePts: null,
        },
        {
          espn_id: "p-laporta",
          name: "S. LaPorta",
          position: "TE",
          team: "DET",
          slot: "TE",
          actual_pts: 146.9,
          expected_pts: 134.2,
          actual_ppg: 13.4,
          expected_ppg: 12.2,
          air_yards: 820,
          games: 11,
          luck_delta: 12.7,
          luck_delta_ppg: 1.2,
          gameStatus: "CHI 35-39 Final",
          statLine: "4 REC, 44 YDS, TD",
          rostPct: 97.4,
          rostDelta: 0.4,
          projectedGamePts: 10.8,
          actualGamePts: 14.4,
          fieldBadge: "redzone",
        },
        {
          espn_id: "p-metcalf",
          name: "D. Metcalf",
          position: "WR",
          team: "PIT",
          slot: "FLX",
          actual_pts: 156.4,
          expected_pts: 143.1,
          actual_ppg: 14.2,
          expected_ppg: 13.0,
          air_yards: 1265,
          games: 11,
          luck_delta: 13.3,
          luck_delta_ppg: 1.2,
          gameStatus: "DEN 27-5 Final",
          statLine: "3 REC, 36 YDS, TD",
          rostPct: 98.1,
          rostDelta: 0.3,
          projectedGamePts: 9.9,
          actualGamePts: 12.6,
          weatherIcon: "snow",
        },
        {
          espn_id: "p-rams-dst",
          name: "Rams D/ST",
          position: "D/ST",
          team: "LAR",
          slot: "D/ST",
          actual_pts: 121.0,
          expected_pts: 106.5,
          actual_ppg: 11.0,
          expected_ppg: 9.7,
          air_yards: 0,
          games: 11,
          luck_delta: 14.5,
          luck_delta_ppg: 1.3,
          gameStatus: "GB 26-13 Final",
          statLine: "26-13 Final · 4 Sacks",
          rostPct: 62.0,
          rostDelta: 3.4,
          projectedGamePts: 9.2,
          actualGamePts: 12.0,
        },
      ],
    },
    {
      roster_id: 3,
      teamName: "Northside Blitz",
      owner: "Devon Brooks",
      actual_record: "7-4",
      all_play_record: "8-3-0",
      streak: "W2",
      winProb: 62,
      liveScore: 94.2,
      projectedScore: 138.5,
      yetToPlay: 4,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".636",
      gb: "-",
      rank: 1,
      schedule_luck: -0.6,
      players: [
        {
          espn_id: "p-goff",
          name: "J. Goff",
          position: "QB",
          team: "DET",
          slot: "QB",
          actual_pts: 229.8,
          expected_pts: 218.0,
          actual_ppg: 20.9,
          expected_ppg: 19.8,
          air_yards: 1720,
          games: 11,
          luck_delta: 11.8,
          luck_delta_ppg: 1.1,
          gameStatus: "CHI 35-39 Final",
          statLine: "298 YDS, 2 TD",
          rostPct: 92.3,
          rostDelta: 2.1,
          projectedGamePts: 19.4,
          actualGamePts: 21.9,
          weatherIcon: "indoor",
        },
      ],
    },
    {
      roster_id: 4,
      teamName: "Harbor Hawks",
      owner: "Samira Patel",
      actual_record: "7-4",
      all_play_record: "7-4-0",
      streak: "W1",
      winProb: 54,
      liveScore: 89.1,
      projectedScore: 131.8,
      yetToPlay: 4,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".636",
      gb: "-",
      rank: 1,
      schedule_luck: 0.1,
      players: [],
    },
    {
      roster_id: 5,
      teamName: "Red River Runners",
      owner: "Chris Alvarez",
      actual_record: "6-5",
      all_play_record: "6-5-0",
      streak: "L1",
      winProb: 48,
      liveScore: 77.3,
      projectedScore: 124.9,
      yetToPlay: 4,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".545",
      gb: "1",
      rank: 4,
      schedule_luck: 0.2,
      players: [],
    },
    {
      roster_id: 6,
      teamName: "Metro Mavs",
      owner: "Hannah Kim",
      actual_record: "6-5",
      all_play_record: "7-4-0",
      streak: "W3",
      winProb: 58,
      liveScore: 91.5,
      projectedScore: 129.4,
      yetToPlay: 3,
      inPlay: 1,
      division: "EAST DIVISION",
      winPct: ".545",
      gb: "1",
      rank: 4,
      schedule_luck: -0.8,
      players: [],
    },
    {
      roster_id: 7,
      teamName: "Bayfront Brigade",
      owner: "Noah Foster",
      actual_record: "6-5",
      all_play_record: "5-6-0",
      streak: "L2",
      winProb: 41,
      liveScore: 71.8,
      projectedScore: 118.2,
      yetToPlay: 5,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".545",
      gb: "1",
      rank: 4,
      schedule_luck: 0.9,
      players: [],
    },
    {
      roster_id: 8,
      teamName: "Summit Strikers",
      owner: "Maya Chen",
      actual_record: "5-6",
      all_play_record: "5-6-0",
      streak: "W1",
      winProb: 52,
      liveScore: 82.0,
      projectedScore: 122.6,
      yetToPlay: 4,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".455",
      gb: "2",
      rank: 7,
      schedule_luck: 0.0,
      players: [],
    },
    {
      roster_id: 9,
      teamName: "Westgate Wolves",
      owner: "Liam Davis",
      actual_record: "5-6",
      all_play_record: "6-5-0",
      streak: "L1",
      winProb: 46,
      liveScore: 79.4,
      projectedScore: 120.1,
      yetToPlay: 4,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".455",
      gb: "2",
      rank: 7,
      schedule_luck: -0.5,
      players: [],
    },
    {
      roster_id: 10,
      teamName: "Creekside Crew",
      owner: "Elena Wright",
      actual_record: "4-7",
      all_play_record: "4-7-0",
      streak: "L3",
      winProb: 38,
      liveScore: 68.9,
      projectedScore: 115.4,
      yetToPlay: 5,
      inPlay: 0,
      division: "EAST DIVISION",
      winPct: ".364",
      gb: "3",
      rank: 9,
      schedule_luck: 0.3,
      players: [],
    },
  ],
  trades: [
    {
      team_a_id: 1,
      team_a_owner: "Jordan Taylor",
      give_player: {
        espn_id: "p-gibbs",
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
        espn_id: "p-mcmillan",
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

const AVAILABLE_WAIVER_PLAYERS: Player[] = [
  {
    espn_id: "w-watson",
    name: "D. Watson",
    position: "QB",
    team: "CLE",
    actual_pts: 168.4,
    expected_pts: 175.0,
    actual_ppg: 16.8,
    expected_ppg: 17.5,
    air_yards: 1420,
    games: 10,
    luck_delta: -6.6,
    luck_delta_ppg: -0.7,
    rostPct: 47,
    rostDelta: 4.4,
    gameStatus: "Sun 8:20 PM LV (28th)",
    projectedGamePts: 19.9,
    actualGamePts: null,
  },
  {
    espn_id: "w-mccarthy",
    name: "J. McCarthy",
    position: "QB",
    team: "MIN",
    actual_pts: 149.2,
    expected_pts: 156.1,
    actual_ppg: 14.9,
    expected_ppg: 15.6,
    air_yards: 1290,
    games: 10,
    luck_delta: -6.9,
    luck_delta_ppg: -0.7,
    rostPct: 33,
    rostDelta: 2.5,
    gameStatus: "Sun 1:00 PM @IND (22nd)",
    projectedGamePts: 16.5,
    actualGamePts: null,
    weatherIcon: "indoor",
  },
  {
    espn_id: "w-milton",
    name: "J. Milton",
    position: "QB",
    team: "DAL",
    actual_pts: 131.0,
    expected_pts: 118.4,
    actual_ppg: 16.4,
    expected_ppg: 14.8,
    air_yards: 1050,
    games: 8,
    luck_delta: 12.6,
    luck_delta_ppg: 1.6,
    rostPct: 22,
    rostDelta: 6.2,
    gameStatus: "39-38 Final @DAL (29th)",
    statLine: "331 YDS, 4 TOT TD, INT",
    projectedGamePts: 15.5,
    actualGamePts: 30.74,
  },
  {
    espn_id: "w-smith",
    name: "G. Smith",
    position: "QB",
    team: "LV",
    actual_pts: 172.5,
    expected_pts: 179.0,
    actual_ppg: 15.7,
    expected_ppg: 16.3,
    air_yards: 1540,
    games: 11,
    luck_delta: -6.5,
    luck_delta_ppg: -0.6,
    rostPct: 19,
    rostDelta: 1.3,
    gameStatus: "Sun 1:00 PM @MIA (14th)",
    projectedGamePts: 15.5,
    actualGamePts: null,
  },
  {
    espn_id: "w-jones",
    name: "M. Jones",
    position: "QB",
    team: "SF",
    actual_pts: 128.4,
    expected_pts: 134.8,
    actual_ppg: 14.3,
    expected_ppg: 15.0,
    air_yards: 980,
    games: 9,
    luck_delta: -6.4,
    luck_delta_ppg: -0.7,
    rostPct: 4,
    rostDelta: 3.2,
    gameStatus: "Sun 4:25 PM SEA (2nd)",
    projectedGamePts: 14.6,
    actualGamePts: null,
  },
  {
    espn_id: "w-rudolph",
    name: "M. Rudolph",
    position: "QB",
    team: "TEN",
    actual_pts: 102.8,
    expected_pts: 94.0,
    actual_ppg: 12.9,
    expected_ppg: 11.8,
    air_yards: 815,
    games: 8,
    luck_delta: 8.8,
    luck_delta_ppg: 1.1,
    rostPct: 8,
    rostDelta: 1.1,
    gameStatus: "27-5 Final DEN (20th)",
    statLine: "142 YDS, TD",
    projectedGamePts: 14.3,
    actualGamePts: 9.68,
    weatherIcon: "wind",
  },
  {
    espn_id: "w-mayfield",
    name: "B. Mayfield",
    position: "QB",
    team: "TB",
    actual_pts: 184.2,
    expected_pts: 179.5,
    actual_ppg: 16.7,
    expected_ppg: 16.3,
    air_yards: 1490,
    games: 11,
    luck_delta: 4.7,
    luck_delta_ppg: 0.4,
    rostPct: 20,
    rostDelta: 0.5,
    gameStatus: "Mon 8:15 PM CAR (11th)",
    projectedGamePts: 14.3,
    actualGamePts: null,
  },
];

const PLAYLIST_ITEMS: PlaylistItem[] = [
  {
    id: "hl-1",
    duration: "0:40",
    isNew: true,
    playerName: "Josh Allen",
    caption: "Deep strike downfield into coverage",
    accentFrom: "#14532d",
    accentTo: "#7f1d1d",
  },
  {
    id: "hl-2",
    duration: "0:16",
    isNew: true,
    playerName: "Josh Allen",
    caption: "Red-zone drive breaks open in fourth",
    accentFrom: "#1e3a8a",
    accentTo: "#991b1b",
  },
  {
    id: "hl-3",
    duration: "0:24",
    isNew: false,
    playerName: "Jahmyr Gibbs",
    caption: "Explosive edge run for big yardage",
    accentFrom: "#0f766e",
    accentTo: "#1d4ed8",
  },
];

const MATCHUP_SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLX", "D/ST"] as const;
const POSITION_FILTERS = ["All", "QB", "RB", "WR", "TE", "FLX", "D/ST"] as const;

function AvatarBadge({
  name,
  darkMode,
  size = "md",
  ringGreen = false,
}: {
  name: string;
  darkMode: boolean;
  size?: "sm" | "md" | "lg";
  ringGreen?: boolean;
}) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  const dims =
    size === "sm"
      ? "h-7 w-7 text-[10px]"
      : size === "lg"
      ? "h-14 w-14 text-base"
      : "h-10 w-10 text-xs";

  return (
    <div
      className={`${dims} rounded-full flex items-center justify-center font-bold shrink-0 select-none ${
        darkMode
          ? "bg-[#232830] text-[#F9FAFB] border border-[#323842]"
          : "bg-[#E5E7EB] text-[#111827] border border-[#D1D5DB]"
      } ${ringGreen ? "ring-2 ring-[#22C55E]" : ""}`}
      aria-hidden="true"
    >
      {initials || "RL"}
    </div>
  );
}

function WeatherGlyph({ type, darkMode }: { type?: "indoor" | "snow" | "wind"; darkMode: boolean }) {
  if (!type) return null;
  const colorClass = darkMode ? "text-[#9CA3AF]" : "text-[#6B7280]";
  if (type === "indoor") {
    return (
      <span title="Indoor" className={`inline-flex items-center text-[10px] ${colorClass}`}>
        [Dome]
      </span>
    );
  }
  if (type === "snow") {
    return (
      <span title="Snow" className={`inline-flex items-center text-[10px] ${colorClass}`}>
        [Snow]
      </span>
    );
  }
  return (
    <span title="Wind" className={`inline-flex items-center text-[10px] ${colorClass}`}>
      [Wind]
    </span>
  );
}

function FieldGlyph({ badge, darkMode }: { badge?: "redzone" | "onfield"; darkMode: boolean }) {
  if (!badge) return null;
  if (badge === "redzone") {
    return (
      <span
        title="In Red Zone"
        className="inline-block h-2 w-2 rounded-full bg-[#DC2626] shrink-0"
      />
    );
  }
  return (
    <span
      title="On Field"
      className={`inline-block h-2 w-2 rounded-full border shrink-0 ${
        darkMode ? "border-[#F59E0B] bg-[#F59E0B]/20" : "border-[#D97706] bg-[#D97706]/20"
      }`}
    />
  );
}

export default function Dashboard() {
  const [darkMode, setDarkMode] = useState(false);
  const [activeTab, setActiveTab] = useState<PrimaryTab>("HOME");
  const [sportFilter, setSportFilter] = useState<"Football" | "Hockey">("Football");
  const [leagueSubTab, setLeagueSubTab] = useState<LeagueSubTab>("Standings");
  const [posFilter, setPosFilter] = useState<string>("All");
  const [trendingOpen, setTrendingOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [watchlistedIds, setWatchlistedIds] = useState<string[]>([]);
  const [carouselIndex, setCarouselIndex] = useState(0);

  const [leagueId, setLeagueId] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [espnS2, setEspnS2] = useState("");
  const [swid, setSwid] = useState("");
  const [data, setData] = useState<LeagueReport>(INITIAL_LEAGUE_DATA);
  const [selectedRosterId, setSelectedRosterId] = useState<number>(1);
  const [opponentRosterId, setOpponentRosterId] = useState<number>(2);
  const [tradeFilterTeamId, setTradeFilterTeamId] = useState<number | "ALL">("ALL");
  const [copiedTradeKey, setCopiedTradeKey] = useState<string | null>(null);
  const [recap, setRecap] = useState<WeeklyRecap | null>(null);
  const [recapLoading, setRecapLoading] = useState(false);
  const [copiedRecap, setCopiedRecap] = useState(false);
  const [loading, setLoading] = useState(false);
  const [wakingUpRender, setWakingUpRender] = useState(false);
  const [error, setError] = useState("");
  const [statusToast, setStatusToast] = useState("");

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

  function notify(msg: string) {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? "" : prev));
    }, 2600);
  }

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
    if (!leagueId.trim()) {
      setRecap({
        league_name: data.league_name,
        week: data.week,
        recap_text: `${data.league_name} — Week ${data.week} Recap: ${
          activeTeam?.teamName || "Gridiron Club"
        } sits at ${activeTeam?.actual_record || "7-4"} with ${
          activeTeam?.liveScore.toFixed(2) || "80.44"
        } live points and a ${activeTeam?.winProb || 75}% win probability.`,
      });
      return;
    }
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
      const normalizedTeams: Team[] = json.teams.map((t, idx) => ({
        ...t,
        teamName: (t as Team).teamName || t.owner,
        winProb: (t as Team).winProb ?? 50,
        liveScore: (t as Team).liveScore ?? 0,
        projectedScore: (t as Team).projectedScore ?? 0,
        yetToPlay: (t as Team).yetToPlay ?? 0,
        inPlay: (t as Team).inPlay ?? 0,
        division: (t as Team).division || "EAST DIVISION",
        winPct: (t as Team).winPct || ".500",
        gb: (t as Team).gb || "-",
        rank: (t as Team).rank || idx + 1,
      }));
      setData({
        ...json,
        week: json.week || 12,
        teams: normalizedTeams,
      });
      setTradeFilterTeamId("ALL");
      if (normalizedTeams.length > 0) {
        setSelectedRosterId(normalizedTeams[0].roster_id);
        setOpponentRosterId(normalizedTeams[1]?.roster_id ?? normalizedTeams[0].roster_id);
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

  const opponentTeam = useMemo(
    () =>
      data.teams.find(
        (t) => t.roster_id === opponentRosterId && t.roster_id !== activeTeam?.roster_id
      ) ||
      data.teams.find((t) => t.roster_id !== activeTeam?.roster_id) ||
      data.teams[0],
    [data.teams, opponentRosterId, activeTeam?.roster_id]
  );

  const starters = useMemo(
    () => (activeTeam?.players || []).filter((p) => p.slot !== "BE" && p.slot !== "IR"),
    [activeTeam]
  );

  const benchPlayers = useMemo(
    () => (activeTeam?.players || []).filter((p) => p.slot === "BE" || p.slot === "IR"),
    [activeTeam]
  );

  const filteredWaivers = useMemo(() => {
    return AVAILABLE_WAIVER_PLAYERS.filter((p) => {
      const matchesPos = posFilter === "All" || p.position === posFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.team.toLowerCase().includes(q) ||
        p.position.toLowerCase().includes(q);
      return matchesPos && matchesSearch;
    });
  }, [posFilter, searchQuery]);

  const filteredTrades = useMemo(
    () =>
      data.trades.filter(
        (t) => tradeFilterTeamId === "ALL" || t.team_a_id === tradeFilterTeamId
      ),
    [data.trades, tradeFilterTeamId]
  );

  const canvasBg = darkMode ? "bg-[#0B0D0E] text-[#F9FAFB]" : "bg-[#F3F4F6] text-[#111827]";
  const cardBg = darkMode
    ? "bg-[#181B1F] border-[#262B32]"
    : "bg-[#FFFFFF] border-[#E5E7EB]";
  const subtleSurface = darkMode
    ? "bg-[#121417] border-[#262B32]"
    : "bg-[#F9FAFB] border-[#ECEEF2]";
  const mutedText = darkMode ? "text-[#9CA3AF]" : "text-[#6B7280]";
  const primaryText = darkMode ? "text-[#F9FAFB]" : "text-[#111827]";
  const hairlineBorder = darkMode ? "border-[#262B32]" : "border-[#E5E7EB]";

  const primaryTeam = activeTeam || data.teams[0];
  const rivalTeam = opponentTeam || data.teams[1] || data.teams[0];

  function toggleWatchlist(player: Player) {
    setWatchlistedIds((prev) => {
      const exists = prev.includes(player.espn_id);
      const next = exists ? prev.filter((id) => id !== player.espn_id) : [...prev, player.espn_id];
      notify(exists ? `Removed ${player.name} from claim list` : `Added ${player.name} to claim list`);
      return next;
    });
  }

  return (
    <div className={`min-h-screen ${canvasBg} tabular-nums transition-colors duration-150`}>
      <div className="max-w-xl mx-auto min-h-screen flex flex-col">
        <header
          className={`sticky top-0 z-30 border-b ${hairlineBorder} ${
            darkMode ? "bg-[#0B0D0E]/95" : "bg-[#FFFFFF]/95"
          } backdrop-blur`}
        >
          {activeTab === "HOME" ? (
            <div className="px-4 pt-3 pb-2.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => notify("League settings")}
                  className={`h-8 w-8 rounded-full flex items-center justify-center ${mutedText} hover:opacity-80`}
                  aria-label="Settings"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                </button>

                <div className="flex items-center gap-1.5">
                  <span className="text-lg font-black tracking-tight uppercase">
                    ROSTERLAB <span className="text-[#16A34A] dark:text-[#22C55E]">FANTASY</span>
                  </span>
                  <span className={`text-xs ${mutedText}`}>▾</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDarkMode((prev) => !prev)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      darkMode
                        ? "bg-[#181B1F] border-[#262B32] text-[#F9FAFB] hover:border-[#22C55E]"
                        : "bg-[#F3F4F6] border-[#E5E7EB] text-[#111827] hover:border-[#16A34A]"
                    }`}
                  >
                    {darkMode ? "Light" : "Dark"}
                  </button>
                  <button
                    type="button"
                    onClick={() => notify("League chat opened")}
                    className={`h-8 w-8 rounded-full flex items-center justify-center ${
                      darkMode ? "bg-[#232830] text-[#F9FAFB]" : "bg-[#F3F4F6] text-[#111827]"
                    }`}
                    aria-label="Messages"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSportFilter("Football")}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 transition ${
                    sportFilter === "Football"
                      ? "bg-[#16A34A] dark:bg-[#22C55E] text-white dark:text-[#0B0D0E]"
                      : darkMode
                      ? "bg-[#181B1F] text-[#F9FAFB] border border-[#262B32]"
                      : "bg-[#FFFFFF] text-[#111827] border border-[#E5E7EB]"
                  }`}
                >
                  Football
                </button>
                <button
                  type="button"
                  onClick={() => setSportFilter("Hockey")}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                    sportFilter === "Hockey"
                      ? "bg-[#16A34A] dark:bg-[#22C55E] text-white dark:text-[#0B0D0E]"
                      : darkMode
                      ? "bg-[#181B1F] text-[#F9FAFB] border border-[#262B32]"
                      : "bg-[#FFFFFF] text-[#111827] border border-[#E5E7EB]"
                  }`}
                >
                  Hockey
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("LEAGUE")}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition ${
                    darkMode
                      ? "bg-[#181B1F] text-[#F9FAFB] border border-[#262B32]"
                      : "bg-[#FFFFFF] text-[#111827] border border-[#E5E7EB]"
                  }`}
                >
                  + Create Or Join League
                </button>
              </div>
            </div>
          ) : (
            <div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("HOME")}
                  className={`h-8 w-8 flex items-center justify-center rounded-full ${primaryText} hover:opacity-75`}
                  aria-label="Back to Home"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                    <path d="M15 18l-6-6 6-6" />
                  </svg>
                </button>

                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#16A34A]/15 text-[#16A34A] dark:text-[#22C55E] text-xs font-bold shrink-0">
                    RL
                  </span>
                  <select
                    aria-label="Select Team"
                    value={primaryTeam?.roster_id ?? 1}
                    onChange={(e) => setSelectedRosterId(Number(e.target.value))}
                    className={`bg-transparent text-sm font-bold truncate max-w-[165px] focus:outline-none cursor-pointer ${primaryText}`}
                  >
                    {data.teams.map((t) => (
                      <option
                        key={t.roster_id}
                        value={t.roster_id}
                        className={darkMode ? "bg-[#181B1F] text-[#F9FAFB]" : "bg-white text-[#111827]"}
                      >
                        {t.teamName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDarkMode((prev) => !prev)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                      darkMode
                        ? "bg-[#181B1F] border-[#262B32] text-[#F9FAFB]"
                        : "bg-[#F3F4F6] border-[#E5E7EB] text-[#111827]"
                    }`}
                  >
                    {darkMode ? "Light" : "Dark"}
                  </button>
                  <button
                    type="button"
                    onClick={() => notify("No new alerts")}
                    className={`h-8 w-8 rounded-full flex items-center justify-center ${
                      darkMode ? "bg-[#232830] text-[#F9FAFB]" : "bg-[#F3F4F6] text-[#111827]"
                    }`}
                    aria-label="Notifications"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => notify("League chat opened")}
                    className={`h-8 w-8 rounded-full flex items-center justify-center ${
                      darkMode ? "bg-[#232830] text-[#F9FAFB]" : "bg-[#F3F4F6] text-[#111827]"
                    }`}
                    aria-label="Chat"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </button>
                </div>
              </div>

              <nav className="grid grid-cols-4 text-center">
                {(["ROSTER", "MATCHUP", "PLAYERS", "LEAGUE"] as const).map((tab) => {
                  const active = activeTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`py-2.5 text-xs font-bold tracking-wider uppercase border-b-[3px] transition ${
                        active
                          ? `border-[#16A34A] dark:border-[#22C55E] ${primaryText}`
                          : `border-transparent ${mutedText}`
                      }`}
                    >
                      {tab}
                    </button>
                  );
                })}
              </nav>
            </div>
          )}
        </header>

        <section className="px-4 pt-3 space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchLeague(leagueId);
            }}
            className={`p-2.5 rounded-xl border ${cardBg} flex flex-wrap items-center gap-2`}
          >
            <input
              type="text"
              placeholder="Paste ESPN League ID or URL..."
              value={leagueId}
              onChange={(e) => setLeagueId(e.target.value)}
              className={`flex-1 min-w-[160px] rounded-lg px-3 py-1.5 text-xs border focus:outline-none ${
                darkMode
                  ? "bg-[#121417] border-[#262B32] text-[#F9FAFB] focus:border-[#22C55E]"
                  : "bg-[#F9FAFB] border-[#E5E7EB] text-[#111827] focus:border-[#16A34A]"
              }`}
            />
            <button
              type="button"
              onClick={() => setIsPrivate((prev) => !prev)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                darkMode ? "border-[#262B32] text-[#9CA3AF]" : "border-[#E5E7EB] text-[#6B7280]"
              }`}
            >
              {isPrivate ? "Hide Cookies" : "Private?"}
            </button>
            <button
              type="submit"
              disabled={isRequestActive}
              className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#16A34A] dark:bg-[#22C55E] text-white dark:text-[#0B0D0E] disabled:opacity-50"
            >
              {loading ? "Crunching..." : "Sync League"}
            </button>
          </form>

          {isPrivate && (
            <div className={`grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-xl border ${cardBg}`}>
              <input
                type="text"
                placeholder="espn_s2 cookie..."
                value={espnS2}
                onChange={(e) => setEspnS2(e.target.value)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-mono border ${
                  darkMode ? "bg-[#121417] border-[#262B32] text-[#F9FAFB]" : "bg-[#F9FAFB] border-[#E5E7EB]"
                }`}
              />
              <input
                type="text"
                placeholder="SWID cookie { ... }..."
                value={swid}
                onChange={(e) => setSwid(e.target.value)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-mono border ${
                  darkMode ? "bg-[#121417] border-[#262B32] text-[#F9FAFB]" : "bg-[#F9FAFB] border-[#E5E7EB]"
                }`}
              />
            </div>
          )}

          {wakingUpRender && (
            <div className="bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <span>
                Render backend is waking up from sleep (~30–60s on cold start while loading nflverse stats).
              </span>
            </div>
          )}

          {error && (
            <div className="bg-[#DC2626]/15 border border-[#DC2626]/40 text-[#DC2626] dark:text-[#EF4444] px-3.5 py-2.5 rounded-xl text-xs">
              {error}
            </div>
          )}

          {statusToast && (
            <div className={`px-3.5 py-2 rounded-xl text-xs font-medium border ${cardBg}`}>
              {statusToast}
            </div>
          )}
        </section>

        <main className="flex-1 px-4 py-4 space-y-4 pb-10">
          {activeTab === "HOME" && (
            <div className="space-y-4">
              <div className={`rounded-2xl border p-4 shadow-sm ${cardBg}`}>
                <div className={`flex items-center justify-between pb-3 border-b border-dashed ${hairlineBorder}`}>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#16A34A]/15 text-[#16A34A] dark:text-[#22C55E] text-xs font-black">
                      F
                    </span>
                    <span className="text-sm font-black tracking-tight uppercase">
                      {data.league_name}
                    </span>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                      darkMode ? "bg-[#232830] text-[#D1D5DB]" : "bg-[#F3F4F6] text-[#374151]"
                    }`}
                  >
                    Week {data.week}
                  </span>
                </div>

                <div className="pt-4 pb-2 grid grid-cols-2 gap-3 items-center">
                  <div className="flex items-center gap-2.5">
                    <AvatarBadge name={primaryTeam.teamName} darkMode={darkMode} size="lg" />
                    <div>
                      <div className="text-2xl sm:text-3xl font-black tracking-tight leading-none">
                        {primaryTeam.liveScore.toFixed(2)}
                      </div>
                      <div className={`text-xs mt-1 flex items-center gap-1 ${mutedText}`}>
                        <span>{primaryTeam.projectedScore.toFixed(2)}</span>
                        <span className="text-[#16A34A] dark:text-[#22C55E] text-[10px]">▲</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 text-right">
                    <div>
                      <div className="text-2xl sm:text-3xl font-black tracking-tight leading-none">
                        {rivalTeam.liveScore.toFixed(2)}
                      </div>
                      <div className={`text-xs mt-1 flex items-center justify-end gap-1 ${mutedText}`}>
                        <span className="text-[#16A34A] dark:text-[#22C55E] text-[10px]">▲</span>
                        <span>{rivalTeam.projectedScore.toFixed(2)}</span>
                      </div>
                    </div>
                    <AvatarBadge name={rivalTeam.teamName} darkMode={darkMode} size="lg" />
                  </div>
                </div>

                <div className="py-2">
                  <div className="flex items-center justify-between text-xs font-bold mb-1.5">
                    <span>{primaryTeam.winProb}%</span>
                    <span>{rivalTeam.winProb}%</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className={`h-1.5 rounded-full overflow-hidden ${darkMode ? "bg-[#262B32]" : "bg-[#E5E7EB]"}`}>
                      <div
                        className="h-full bg-[#16A34A] dark:bg-[#22C55E] rounded-full"
                        style={{ width: `${primaryTeam.winProb}%` }}
                      />
                    </div>
                    <div className={`h-1.5 rounded-full overflow-hidden ${darkMode ? "bg-[#262B32]" : "bg-[#E5E7EB]"} flex justify-end`}>
                      <div
                        className="h-full bg-[#16A34A] dark:bg-[#22C55E] rounded-full"
                        style={{ width: `${rivalTeam.winProb}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className={`pt-2 pb-3 border-b border-dashed ${hairlineBorder} grid grid-cols-2 gap-3 text-xs`}>
                  <div>
                    <p className="font-bold truncate">{primaryTeam.teamName}</p>
                    <p className={`${mutedText} mt-0.5`}>
                      {primaryTeam.owner} • {primaryTeam.actual_record}{" "}
                      {primaryTeam.streak && (
                        <span className="text-[#DC2626] dark:text-[#EF4444] font-semibold">
                          ({primaryTeam.streak})
                        </span>
                      )}
                    </p>
                    <p className={`${mutedText} mt-0.5`}>
                      Yet to Play <strong className={primaryText}>({primaryTeam.yetToPlay})</strong> | In Play{" "}
                      <strong className={primaryText}>({primaryTeam.inPlay})</strong>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold truncate">{rivalTeam.teamName}</p>
                    <p className={`${mutedText} mt-0.5`}>
                      {rivalTeam.owner} • {rivalTeam.actual_record}{" "}
                      {rivalTeam.streak && (
                        <span className="text-[#DC2626] dark:text-[#EF4444] font-semibold">
                          ({rivalTeam.streak})
                        </span>
                      )}
                    </p>
                    <p className={`${mutedText} mt-0.5`}>
                      Yet to Play <strong className={primaryText}>({rivalTeam.yetToPlay})</strong> | In Play{" "}
                      <strong className={primaryText}>({rivalTeam.inPlay})</strong>
                    </p>
                  </div>
                </div>

                <div className="pt-3.5 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab("ROSTER")}
                    className="py-2 px-4 rounded-full border-[1.5px] border-[#2563EB] text-[#2563EB] dark:text-[#60A5FA] dark:border-[#3B82F6] text-xs font-bold hover:opacity-85 transition"
                  >
                    My Team
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab("MATCHUP")}
                    className="py-2 px-4 rounded-full border-[1.5px] border-[#2563EB] text-[#2563EB] dark:text-[#60A5FA] dark:border-[#3B82F6] text-xs font-bold hover:opacity-85 transition"
                  >
                    Matchup
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                {[0, 1, 2, 3].map((dot) => (
                  <button
                    key={dot}
                    type="button"
                    onClick={() => setCarouselIndex(dot)}
                    aria-label={`Slide ${dot + 1}`}
                    className={`rounded-full transition ${
                      carouselIndex === dot
                        ? `h-2.5 w-2.5 border-2 ${
                            darkMode ? "border-[#F9FAFB] bg-transparent" : "border-[#111827] bg-transparent"
                          }`
                        : `h-2 w-2 ${darkMode ? "bg-[#374151]" : "bg-[#9CA3AF]"}`
                    }`}
                  />
                ))}
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <div className="flex items-center gap-2.5">
                  <AvatarBadge name={primaryTeam.teamName} darkMode={darkMode} size="md" />
                  <div>
                    <h2 className="text-sm font-black uppercase tracking-wide">TEAM PLAYLIST</h2>
                    <p className={`text-[11px] font-semibold uppercase tracking-wider ${mutedText}`}>
                      {primaryTeam.teamName}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {PLAYLIST_ITEMS.slice(0, 2).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => notify(`Playing highlight: ${item.caption}`)}
                      className={`rounded-xl border overflow-hidden cursor-pointer ${subtleSurface}`}
                    >
                      <div
                        className="relative h-24 flex items-center justify-center"
                        style={{
                          background: `linear-gradient(135deg, ${item.accentFrom}, ${item.accentTo})`,
                        }}
                      >
                        {item.isNew && (
                          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase bg-[#2563EB] text-white">
                            NEW
                          </span>
                        )}
                        <span className="h-9 w-9 rounded-full bg-black/55 text-white flex items-center justify-center text-xs font-bold">
                          ▶
                        </span>
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white text-[10px] font-bold">
                          {item.duration}
                        </span>
                      </div>
                      <div className="p-2.5 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <AvatarBadge name={item.playerName} darkMode={darkMode} size="sm" />
                          <span className="text-xs font-bold truncate">{item.playerName}</span>
                        </div>
                        <p className={`text-[11px] line-clamp-2 leading-snug ${mutedText}`}>
                          {item.caption}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider">
                    ROSTERLAB WEEKLY RECAP &amp; xFP EDGE
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerateRecap}
                    disabled={isRequestActive}
                    className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#2563EB] text-white disabled:opacity-50"
                  >
                    {recapLoading ? "Generating..." : "Generate Recap"}
                  </button>
                </div>

                {recap && (
                  <div className={`p-3 rounded-xl border text-xs space-y-2 ${subtleSurface}`}>
                    <div className="flex items-center justify-between">
                      <span className="font-bold">Week {recap.week ?? data.week} Recap</span>
                      <button
                        type="button"
                        onClick={handleCopyRecap}
                        className="text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA]"
                      >
                        {copiedRecap ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p className="leading-relaxed whitespace-pre-wrap">{recap.recap_text}</p>
                  </div>
                )}

                {filteredTrades.slice(0, 1).map((trade, i) => {
                  const key = `${trade.give_player.espn_id}-${trade.get_player.espn_id}-${i}`;
                  return (
                    <div key={key} className={`p-3 rounded-xl border text-xs ${subtleSurface}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          Sell {trade.give_player.name} → Buy {trade.get_player.name}
                        </span>
                        <span className="text-[#16A34A] dark:text-[#22C55E] font-extrabold">
                          +{trade.net_xfp_gain} xFP/G
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyTradePitch(trade, key)}
                        className="mt-2 text-[11px] font-bold text-[#2563EB] dark:text-[#60A5FA]"
                      >
                        {copiedTradeKey === key ? "Copied Trade Pitch!" : "Copy Trade Pitch"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "MATCHUP" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setLeagueSubTab("Scoreboard");
                    setActiveTab("LEAGUE");
                  }}
                  className={`px-3 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 ${cardBg}`}
                >
                  <span className="px-1.5 py-0.5 rounded bg-[#16A34A]/15 text-[#16A34A] dark:text-[#22C55E] text-[10px] font-bold">
                    {primaryTeam.actual_record}
                  </span>
                  <span>League Scores</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const idx = data.teams.findIndex((t) => t.roster_id === rivalTeam.roster_id);
                    const next = data.teams[(idx + 1) % data.teams.length];
                    if (next) setOpponentRosterId(next.roster_id);
                  }}
                  className={`px-3 py-1 rounded-full border text-xs font-bold flex items-center gap-1.5 ${cardBg}`}
                >
                  <AvatarBadge name={primaryTeam.teamName} darkMode={darkMode} size="sm" />
                  <span className={mutedText}>vs</span>
                  <AvatarBadge name={rivalTeam.teamName} darkMode={darkMode} size="sm" />
                </button>

                <div className={`px-3 py-1.5 rounded-full border text-xs font-bold flex items-center gap-1.5 ${cardBg}`}>
                  <span>{primaryTeam.liveScore.toFixed(2)}</span>
                  <span className={mutedText}>vs</span>
                  <span>{rivalTeam.liveScore.toFixed(2)}</span>
                </div>
              </div>

              <div className={`rounded-2xl border p-4 ${cardBg}`}>
                <div className="grid grid-cols-2 gap-3 items-center">
                  <div className="flex items-center gap-2.5">
                    <AvatarBadge name={primaryTeam.teamName} darkMode={darkMode} size="lg" />
                    <div>
                      <div className="text-2xl sm:text-3xl font-black leading-none">
                        {primaryTeam.liveScore.toFixed(2)}
                      </div>
                      <div className={`text-xs mt-1 flex items-center gap-1 ${mutedText}`}>
                        <span>{primaryTeam.projectedScore.toFixed(1)}</span>
                        <span className="text-[#16A34A] dark:text-[#22C55E] text-[10px]">▲</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2.5 text-right">
                    <div>
                      <div className="text-2xl sm:text-3xl font-black leading-none">
                        {rivalTeam.liveScore.toFixed(2)}
                      </div>
                      <div className={`text-xs mt-1 flex items-center justify-end gap-1 ${mutedText}`}>
                        <span className="text-[#16A34A] dark:text-[#22C55E] text-[10px]">▲</span>
                        <span>{rivalTeam.projectedScore.toFixed(1)}</span>
                      </div>
                    </div>
                    <AvatarBadge name={rivalTeam.teamName} darkMode={darkMode} size="lg" />
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="font-bold">{primaryTeam.teamName}</p>
                    <p className={mutedText}>
                      {primaryTeam.owner} • {primaryTeam.actual_record}{" "}
                      {primaryTeam.streak && (
                        <span className="text-[#DC2626] dark:text-[#EF4444]">({primaryTeam.streak})</span>
                      )}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{rivalTeam.teamName}</p>
                    <p className={mutedText}>
                      {rivalTeam.owner} • {rivalTeam.actual_record}{" "}
                      {rivalTeam.streak && (
                        <span className="text-[#DC2626] dark:text-[#EF4444]">({rivalTeam.streak})</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold">{primaryTeam.winProb}%</span>
                  <button
                    type="button"
                    onClick={() =>
                      notify(
                        `Win Probability: ${primaryTeam.teamName} ${primaryTeam.winProb}% vs ${rivalTeam.teamName} ${rivalTeam.winProb}%`
                      )
                    }
                    className="px-5 py-1.5 rounded-full bg-[#2563EB] text-white text-xs font-bold"
                  >
                    Win Prob
                  </button>
                  <span className="text-xs font-extrabold">{rivalTeam.winProb}%</span>
                </div>
              </div>

              <div className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between ${cardBg}`}>
                <span className="text-xs font-extrabold">Matchup Moments</span>
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold uppercase ${subtleSurface}`}>
                  4 TOUCHDOWNS
                </span>
              </div>

              <div className={`rounded-2xl border overflow-hidden divide-y ${hairlineBorder} ${cardBg}`}>
                {MATCHUP_SLOTS.map((slot, idx) => {
                  const leftP =
                    primaryTeam.players.find((p) => p.slot === slot) ||
                    primaryTeam.players[idx] ||
                    primaryTeam.players[0];
                  const rightP =
                    rivalTeam.players.find((p) => p.slot === slot) ||
                    rivalTeam.players[idx] ||
                    rivalTeam.players[0];

                  return (
                    <div key={`${slot}-${idx}`} className="grid grid-cols-[1fr_42px_1fr] items-stretch text-xs">
                      <div className="p-2.5 flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 font-bold truncate">
                            <span className="truncate">{leftP?.name || "Open"}</span>
                            {leftP?.statusTag && (
                              <span className="text-[10px] font-extrabold text-[#DC2626] dark:text-[#EF4444]">
                                {leftP.statusTag[0]}
                              </span>
                            )}
                          </div>
                          <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>
                            {leftP?.gameStatus || "Sun 1:00 PM"}
                          </p>
                          {leftP?.statLine && (
                            <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>{leftP.statLine}</p>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-extrabold">
                            {leftP?.actualGamePts !== null && leftP?.actualGamePts !== undefined
                              ? leftP.actualGamePts
                              : "-"}
                          </div>
                          <div className={`text-[10px] ${mutedText}`}>
                            {leftP?.projectedGamePts ?? "12.0"}
                          </div>
                        </div>
                      </div>

                      <div
                        className={`flex items-center justify-center font-extrabold text-[11px] border-x ${hairlineBorder} ${mutedText} ${
                          darkMode ? "bg-[#121417]" : "bg-[#F9FAFB]"
                        }`}
                      >
                        {slot}
                      </div>

                      <div className="p-2.5 flex items-start justify-between gap-1.5 text-right">
                        <div className="shrink-0">
                          <div className="font-extrabold">
                            {rightP?.actualGamePts !== null && rightP?.actualGamePts !== undefined
                              ? rightP.actualGamePts
                              : "-"}
                          </div>
                          <div className={`text-[10px] ${mutedText}`}>
                            {rightP?.projectedGamePts ?? "11.4"}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center justify-end gap-1 font-bold truncate">
                            {rightP?.statusTag && (
                              <span className="text-[10px] font-extrabold text-[#D97706]">
                                {rightP.statusTag[0]}
                              </span>
                            )}
                            <span className="truncate">{rightP?.name || "Open"}</span>
                          </div>
                          <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>
                            {rightP?.gameStatus || "Sun 4:05 PM"}
                          </p>
                          {rightP?.statLine && (
                            <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>{rightP.statLine}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "ROSTER" && (
            <div className="space-y-3">
              <div className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${cardBg}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarBadge name={primaryTeam.teamName} darkMode={darkMode} size="lg" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-base font-black truncate">{primaryTeam.teamName}</h2>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-500 text-[10px] font-extrabold">
                        2026
                      </span>
                    </div>
                    <p className={`text-xs mt-0.5 ${mutedText}`}>
                      {primaryTeam.owner} • {primaryTeam.actual_record}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-2xl font-black leading-none">
                    {primaryTeam.liveScore.toFixed(2)}
                  </div>
                  <div className="text-xs font-bold text-[#16A34A] dark:text-[#22C55E] mt-1">
                    ▲ {primaryTeam.projectedScore.toFixed(1)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: "Achievements", sub: "NEW", dotRed: true },
                  { label: "News", sub: "NEW", dotRed: true },
                  { label: "Claims", sub: `${watchlistedIds.length} Pending`, dotRed: false },
                  { label: "Trades", sub: `${filteredTrades.length} Offers`, dotRed: false },
                ].map((act) => (
                  <button
                    key={act.label}
                    type="button"
                    onClick={() => notify(`${act.label}: ${act.sub}`)}
                    className={`rounded-xl border p-2.5 text-left transition ${cardBg}`}
                  >
                    <p className="text-[11px] font-bold truncate">{act.label}</p>
                    <p className={`text-[10px] mt-1 flex items-center gap-1 ${mutedText}`}>
                      <span>{act.sub}</span>
                      {act.dotRed && (
                        <span className="h-2 w-2 rounded-full bg-[#DC2626] inline-block" />
                      )}
                    </p>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() =>
                    setData((prev) => ({ ...prev, week: Math.max(1, prev.week - 1) }))
                  }
                  className={`p-1.5 rounded-full ${mutedText}`}
                  aria-label="Previous Week"
                >
                  ‹
                </button>
                <span className="text-xs font-extrabold">Week {data.week}</span>
                <button
                  type="button"
                  onClick={() =>
                    setData((prev) => ({ ...prev, week: Math.min(18, prev.week + 1) }))
                  }
                  className={`p-1.5 rounded-full ${mutedText}`}
                  aria-label="Next Week"
                >
                  ›
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => notify("Quick Lineup optimized by projected points")}
                  className="py-2 px-4 rounded-full border-[1.5px] border-[#2563EB] text-[#2563EB] dark:text-[#60A5FA] dark:border-[#3B82F6] text-xs font-bold"
                >
                  Quick Lineup
                </button>
                <button
                  type="button"
                  onClick={() => notify("Showing Matchup Stats")}
                  className="py-2 px-4 rounded-full border-[1.5px] border-[#2563EB] text-[#2563EB] dark:text-[#60A5FA] dark:border-[#3B82F6] text-xs font-bold"
                >
                  Matchup Stats ▾
                </button>
              </div>

              <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                <div className={`px-4 py-2.5 border-b ${hairlineBorder} flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider ${mutedText}`}>
                  <span>EDIT STARTERS</span>
                  <span>SCORE</span>
                </div>

                <div className={`divide-y ${hairlineBorder}`}>
                  {starters.map((p) => (
                    <div key={p.espn_id} className="px-3.5 py-3 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-9 py-1 rounded-full border text-center text-[10px] font-extrabold shrink-0 ${
                            p.slot === "WR" || p.slot === "FLX"
                              ? "border-[#2563EB] text-[#2563EB] dark:text-[#60A5FA]"
                              : `${hairlineBorder} ${mutedText}`
                          }`}
                        >
                          {p.slot || p.position}
                        </span>

                        <div className="relative shrink-0">
                          <AvatarBadge name={p.name} darkMode={darkMode} size="md" />
                          {p.statusTag && (
                            <span className="-bottom-1 left-1/2 -translate-x-1/2 absolute px-1 rounded bg-[#DC2626] text-white text-[9px] font-black">
                              {p.statusTag}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold truncate">
                            <span className="truncate">{p.name}</span>
                            <span className={`text-[10px] font-semibold ${mutedText}`}>{p.position}</span>
                            <FieldGlyph badge={p.fieldBadge} darkMode={darkMode} />
                          </div>
                          <p className={`text-[10px] truncate mt-0.5 flex items-center gap-1 ${mutedText}`}>
                            <span>{p.gameStatus || "Sun 1:00 PM"}</span>
                            <WeatherGlyph type={p.weatherIcon} darkMode={darkMode} />
                          </p>
                          <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>{p.statLine}</p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-extrabold">
                          {p.actualGamePts !== null && p.actualGamePts !== undefined
                            ? p.actualGamePts
                            : "-"}
                        </div>
                        <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                          {p.projectedGamePts ?? "12.0"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                <div className={`px-4 py-2.5 border-b ${hairlineBorder} flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider ${mutedText}`}>
                  <span>EDIT BENCH</span>
                  <span>SCORE</span>
                </div>

                <div className={`divide-y ${hairlineBorder}`}>
                  {benchPlayers.map((p) => (
                    <div key={p.espn_id} className="px-3.5 py-3 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-9 py-1 rounded-full border text-center text-[10px] font-extrabold shrink-0 ${hairlineBorder} ${mutedText}`}
                        >
                          {p.slot || "BE"}
                        </span>
                        <AvatarBadge name={p.name} darkMode={darkMode} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold truncate">
                            <span className="truncate">{p.name}</span>
                            <span className={`text-[10px] font-semibold ${mutedText}`}>{p.position}</span>
                          </div>
                          <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>
                            {p.gameStatus || "Sun 1:00 PM"}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-xs font-extrabold">-</div>
                        <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                          {p.projectedGamePts ?? "12.5"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] ${mutedText} ${cardBg}`}>
                <span>[Dome] Indoor</span>
                <span>[Snow] Snow</span>
                <span>[Wind] Wind</span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#DC2626]" /> In Red Zone
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full border border-[#D97706]" /> On Field
                </span>
              </div>
            </div>
          )}

          {activeTab === "PLAYERS" && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setShowSearchBar((prev) => !prev)}
                  className={`h-8 w-8 rounded-full border flex items-center justify-center shrink-0 ${cardBg}`}
                  aria-label="Search Players"
                >
                  🔍
                </button>
                <button
                  type="button"
                  onClick={() => setPosFilter("All")}
                  className={`h-8 w-8 rounded-full border flex items-center justify-center shrink-0 ${cardBg}`}
                  aria-label="Filter Players"
                >
                  ☰
                </button>
                {POSITION_FILTERS.map((pos) => {
                  const active = posFilter === pos;
                  return (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setPosFilter(pos)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${
                        active
                          ? darkMode
                            ? "bg-[#262B32] text-[#F9FAFB] border-[#4B5563]"
                            : "bg-[#E5E7EB] text-[#111827] border-[#111827]"
                          : `${cardBg} ${mutedText}`
                      }`}
                    >
                      {pos}
                    </button>
                  );
                })}
              </div>

              {showSearchBar && (
                <input
                  type="text"
                  placeholder="Search player name, team, or position..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`w-full rounded-xl px-3.5 py-2 text-xs border focus:outline-none ${cardBg}`}
                />
              )}

              <div className={`rounded-xl border px-4 py-3 ${cardBg}`}>
                <button
                  type="button"
                  onClick={() => setTrendingOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between text-xs font-black uppercase tracking-wider"
                >
                  <span>TRENDING &amp; RECOMMENDED PLAYERS</span>
                  <span className={mutedText}>{trendingOpen ? "⌃" : "⌄"}</span>
                </button>
                {trendingOpen && (
                  <p className={`text-[11px] mt-2 ${mutedText}`}>
                    Top xFP usage risers and high-upside waiver adds for Week {data.week}.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider">AVAILABLE</span>
                  <button
                    type="button"
                    onClick={() => notify("Sorted by xFP trend")}
                    className={`h-7 w-7 rounded-full border flex items-center justify-center text-xs ${cardBg}`}
                    aria-label="Trend sort"
                  >
                    📈
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => notify("Matchup Stats view active")}
                  className={`px-3 py-1.5 rounded-full border text-xs font-semibold ${cardBg}`}
                >
                  Matchup Stats ▾
                </button>
              </div>

              <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                <div className={`px-3.5 py-2 border-b ${hairlineBorder} grid grid-cols-[1fr_52px_56px] text-[10px] font-extrabold uppercase tracking-wider ${mutedText}`}>
                  <span>PLAYERS</span>
                  <span className="text-right">PROJ</span>
                  <span className="text-right">SCORE</span>
                </div>

                <div className={`divide-y ${hairlineBorder}`}>
                  {filteredWaivers.map((p) => {
                    const added = watchlistedIds.includes(p.espn_id);
                    return (
                      <div
                        key={p.espn_id}
                        className="px-3.5 py-3 grid grid-cols-[1fr_52px_56px] items-center gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleWatchlist(p)}
                            className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                              added
                                ? "bg-[#2563EB] text-white"
                                : p.actualGamePts !== null && p.actualGamePts !== undefined
                                ? "bg-[#D97706] text-white"
                                : "bg-[#16A34A] dark:bg-[#22C55E] text-white dark:text-[#0B0D0E]"
                            }`}
                            aria-label={`Add ${p.name}`}
                          >
                            {added ? "✓" : "+"}
                          </button>

                          <AvatarBadge name={p.name} darkMode={darkMode} size="md" />

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-bold truncate">
                              <span className="truncate">{p.name}</span>
                              <span className={`text-[10px] font-semibold ${mutedText}`}>
                                {p.position}
                              </span>
                              <span className={`text-[10px] ${mutedText}`}>ⓘ</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] mt-0.5">
                              <span className={mutedText}>{p.rostPct ?? 20}% Rost</span>
                              <span className="text-[#16A34A] dark:text-[#22C55E] font-bold">
                                +{p.rostDelta ?? 1.2} ↑
                              </span>
                            </div>
                            <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>
                              {p.gameStatus}
                            </p>
                            {p.statLine && (
                              <p className={`text-[10px] truncate mt-0.5 ${mutedText}`}>
                                {p.statLine}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right text-xs font-semibold">
                          {p.projectedGamePts?.toFixed(1) ?? "14.0"}
                        </div>
                        <div className="text-right text-xs font-extrabold">
                          {p.actualGamePts !== null && p.actualGamePts !== undefined
                            ? p.actualGamePts
                            : "-"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === "LEAGUE" && (
            <div className="space-y-4">
              <h2 className="text-base font-black uppercase tracking-tight">{data.league_name}</h2>

              <div className="grid grid-cols-5 gap-2 text-center">
                {[
                  { label: "LM Tools", icon: "🔧" },
                  { label: "League Info", icon: "ⓘ" },
                  { label: "League Schedule", icon: "📅" },
                  { label: "Recent Activity", icon: "🕒" },
                  { label: "Fantasy Achievements", icon: "🏅" },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => notify(`${item.label} selected`)}
                    className="flex flex-col items-center gap-1.5 group"
                  >
                    <span
                      className={`h-12 w-12 rounded-full flex items-center justify-center text-base border ${
                        darkMode ? "bg-[#232830] border-[#2E343E]" : "bg-[#E5E7EB] border-[#D1D5DB]"
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className={`text-[10px] font-semibold leading-tight ${mutedText}`}>
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>

              <div
                className={`p-1 rounded-full grid grid-cols-3 text-xs font-bold border ${
                  darkMode ? "bg-[#121417] border-[#262B32]" : "bg-[#E5E7EB] border-[#E5E7EB]"
                }`}
              >
                {(["Standings", "Scoreboard", "Playoffs"] as const).map((sub) => {
                  const active = leagueSubTab === sub;
                  return (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => setLeagueSubTab(sub)}
                      className={`py-2 rounded-full transition ${
                        active
                          ? darkMode
                            ? "bg-[#262B32] text-[#F9FAFB] shadow"
                            : "bg-[#FFFFFF] text-[#111827] shadow"
                          : mutedText
                      }`}
                    >
                      {sub}
                    </button>
                  );
                })}
              </div>

              {leagueSubTab === "Standings" && (
                <div className={`rounded-2xl border overflow-hidden ${cardBg}`}>
                  <div className={`px-3.5 py-2.5 border-b ${hairlineBorder} grid grid-cols-[1fr_56px_48px_32px] text-[10px] font-extrabold uppercase tracking-wider ${mutedText}`}>
                    <span>{primaryTeam.division || "EAST DIVISION"}</span>
                    <span className="text-right">RECORD</span>
                    <span className="text-right">WIN%</span>
                    <span className="text-right">GB</span>
                  </div>

                  <div className={`divide-y ${hairlineBorder}`}>
                    {data.teams.map((team) => {
                      const isCurrentTeam = team.roster_id === primaryTeam.roster_id;
                      return (
                        <div
                          key={team.roster_id}
                          onClick={() => setSelectedRosterId(team.roster_id)}
                          className={`px-3.5 py-3 grid grid-cols-[1fr_56px_48px_32px] items-center gap-2 cursor-pointer transition ${
                            isCurrentTeam
                              ? darkMode
                                ? "bg-[#2563EB]/20"
                                : "bg-[#EFF6FF]"
                              : "hover:opacity-90"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-4 text-xs font-bold ${mutedText}`}>
                              {team.clinched ? `${team.clinched}-` : ""}
                              {team.rank}
                            </span>
                            <AvatarBadge name={team.teamName} darkMode={darkMode} size="md" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#2563EB] dark:text-[#60A5FA] truncate">
                                {team.teamName}
                              </p>
                              <p className={`text-[10px] truncate ${mutedText}`}>{team.owner}</p>
                            </div>
                          </div>

                          <div className="text-right text-xs font-bold">{team.all_play_record}</div>
                          <div className="text-right text-xs font-semibold">{team.winPct}</div>
                          <div className={`text-right text-xs ${mutedText}`}>{team.gb}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {leagueSubTab === "Scoreboard" && (
                <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                  <h3 className="text-xs font-black uppercase tracking-wider">
                    Week {data.week} League Scoreboard
                  </h3>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>{primaryTeam.teamName}</span>
                    <span>
                      {primaryTeam.liveScore.toFixed(2)} – {rivalTeam.liveScore.toFixed(2)}
                    </span>
                    <span>{rivalTeam.teamName}</span>
                  </div>
                </div>
              )}

              {leagueSubTab === "Playoffs" && (
                <div className={`rounded-2xl border p-4 space-y-2 text-xs ${cardBg}`}>
                  <h3 className="font-black uppercase tracking-wider">Playoff Picture</h3>
                  <p className={mutedText}>
                    Top 6 teams advance to the Week 15–17 postseason bracket based on division standing and points for.
                  </p>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}