"use server";

import { headers } from "next/headers";
import { isWeightClass } from "@/lib/inkPhysics";
import { readTrimmedString } from "@/lib/jsonGuards";
import type { MatchDetailDto, MatchMode, WeightClass } from "@/lib/types";
import {
  ActionGuardError,
  assertActionInputRecord,
  assertSamePageAction,
} from "@/server/actionGuard";
import { ensurePlayerSessionForAction } from "@/server/auth";
import { createAppDatabase } from "@/server/db";
import { getServerRuntimeEnv } from "@/server/env";
import { enterAndBattle, nextStreakBattle, SumoServiceError } from "@/server/sumo/service";

export type ActionResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: string };

function isMatchMode(value: unknown): value is MatchMode {
  return value === "streak" || value === "yokozuna" || value === "challenge";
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
    const targetRikishiId =
      typeof input.targetRikishiId === "string" && input.targetRikishiId.trim().length > 0
        ? input.targetRikishiId.trim().slice(0, 64)
        : null;

    const env = await getServerRuntimeEnv();
    if (!env.db) {
      return { ok: false, error: "データベースが利用できません" };
    }

    let userId: string | null = null;
    try {
      const session = await ensurePlayerSessionForAction(headerStore);
      userId = session?.userId ?? null;
    } catch {
      // Never block normal play if anonymous auth cookie issuance fails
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
    const currentMatchId = readTrimmedString(input.currentMatchId, 64);
    const rikishiId = readTrimmedString(input.rikishiId, 64);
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

    const session = await ensurePlayerSessionForAction(headerStore);
    if (!session) {
      return { ok: false, error: "セッションの確認に失敗しました。再度お試しください" };
    }

    const lastOpponentId =
      typeof input.lastOpponentId === "string" && input.lastOpponentId.trim().length > 0
        ? input.lastOpponentId.trim().slice(0, 64)
        : null;

    const match = await nextStreakBattle(session.db, {
      rikishiId,
      userId: session.userId,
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
