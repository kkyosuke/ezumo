"use server";

import { headers } from "next/headers";
import { isWeightClass } from "@/lib/inkPhysics";
import { readTrimmedString } from "@/lib/jsonGuards";
import type { ActionResult, MatchDetailDto, MatchMode, WeightClass } from "@/lib/types";
import {
  ActionGuardError,
  assertActionInputRecord,
  assertSamePageAction,
} from "@/server/actionGuard";
import { ensurePlayerSessionForAction, getActiveSessionFromHeaders } from "@/server/auth";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import {
  enterAndBattle,
  nextStreakBattle,
  runSparringBattle,
  SumoServiceError,
} from "@/server/sumo/service";

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

function isMatchMode(value: unknown): value is Exclude<MatchMode, "sparring"> {
  return value === "streak" || value === "yokozuna" || value === "challenge";
}

function readSafeId(value: unknown): string | null {
  const str = readTrimmedString(value, 64);
  if (!str || !SAFE_ID_PATTERN.test(str)) {
    return null;
  }
  return str;
}

export async function enterAndBattleAction(
  rawInput: unknown,
): Promise<ActionResult<MatchDetailDto>> {
  try {
    const input = assertActionInputRecord(rawInput);
    const pageToken = readTrimmedString(input.pageToken, 2048);
    if (!pageToken) {
      throw new ActionGuardError();
    }

    const headerStore = await headers();
    await assertSamePageAction({
      pageToken,
      expectedScope: "draw",
      expectedPagePath: "/draw",
      headerStore,
    });

    const mode = isMatchMode(input.mode) ? input.mode : "streak";
    const targetWeightClass: WeightClass | null = isWeightClass(input.targetWeightClass)
      ? input.targetWeightClass
      : null;
    const targetRikishiId = readSafeId(input.targetRikishiId);

    const env = await getServerRuntimeEnv();
    if (!env.db) {
      return { ok: false, error: "データベースが利用できません" };
    }

    let userId: string | null = null;
    try {
      const session = await ensurePlayerSessionForAction(headerStore);
      userId = session?.userId ?? null;
    } catch {
      userId = null;
    }

    const db = createAppDatabase(env.db);
    const match = await enterAndBattle(db, {
      mode,
      rawStrokes: input.strokes,
      shikona: input.shikona,
      authorName: input.authorName,
      targetWeightClass,
      targetRikishiId,
      userId,
    });

    return { ok: true, data: match };
  } catch (err) {
    if (err instanceof ActionGuardError) {
      return { ok: false, error: "この操作は正規の画面から実行してください" };
    }
    if (err instanceof SumoServiceError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "取組の開始に失敗しました。もう一度お試しください" };
  }
}

export async function nextStreakMatchAction(
  rawInput: unknown,
): Promise<ActionResult<MatchDetailDto>> {
  try {
    const input = assertActionInputRecord(rawInput);
    const pageToken = readTrimmedString(input.pageToken, 2048);
    const currentMatchId = readSafeId(input.currentMatchId);
    const rikishiId = readSafeId(input.rikishiId);
    if (!pageToken || !currentMatchId || !rikishiId) {
      throw new ActionGuardError();
    }

    const headerStore = await headers();
    await assertSamePageAction({
      pageToken,
      expectedScope: "battle",
      expectedPagePath: `/battle/${currentMatchId}`,
      headerStore,
    });

    // Read-only session lookup: never mint anonymous accounts for unauthenticated callers
    const lookup = await getActiveSessionFromHeaders(headerStore);
    if (lookup.lookupFailed) {
      return { ok: false, error: "セッションの確認に失敗しました。再度お試しください" };
    }
    if (!lookup.session) {
      return { ok: false, error: "この力士で連戦する権限がありません" };
    }

    const lastOpponentId = readSafeId(input.lastOpponentId);
    const match = await nextStreakBattle(lookup.session.db, {
      currentMatchId,
      rikishiId,
      userId: lookup.session.userId,
      lastOpponentId,
    });

    return { ok: true, data: match };
  } catch (err) {
    if (err instanceof ActionGuardError) {
      return { ok: false, error: "この操作は正規の取組画面から実行してください" };
    }
    if (err instanceof SumoServiceError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "次の取組の生成に失敗しました。もう一度お試しください" };
  }
}

export async function sparringMatchAction(
  rawInput: unknown,
): Promise<ActionResult<MatchDetailDto>> {
  try {
    const input = assertActionInputRecord(rawInput);
    const pageToken = readTrimmedString(input.pageToken, 2048);
    const eastRikishiId = readSafeId(input.eastRikishiId);
    const westRikishiId = readSafeId(input.westRikishiId);
    if (!pageToken || !eastRikishiId || !westRikishiId) {
      throw new ActionGuardError();
    }

    const headerStore = await headers();
    await assertSamePageAction({
      pageToken,
      expectedScope: "my-beya",
      expectedPagePath: "/my-beya",
      headerStore,
    });

    const lookup = await getActiveSessionFromHeaders(headerStore);
    if (lookup.lookupFailed) {
      return { ok: false, error: "セッションの確認に失敗しました。再度お試しください" };
    }
    if (!lookup.session) {
      return { ok: false, error: "部屋内スパーリングを実行する権限がありません" };
    }

    const match = await runSparringBattle(lookup.session.db, {
      userId: lookup.session.userId,
      eastRikishiId,
      westRikishiId,
    });

    return { ok: true, data: match };
  } catch (err) {
    if (err instanceof ActionGuardError) {
      return { ok: false, error: "この操作は正規のマイ部屋画面から実行してください" };
    }
    if (err instanceof SumoServiceError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "スパーリングの開始に失敗しました。もう一度お試しください" };
  }
}
