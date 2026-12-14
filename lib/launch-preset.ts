import type { NewThreadComposerProps, NewThreadRequest } from "@get-bb/plugin-sdk/app";
import { z } from "zod";

export const launchPresetSchema = z
  .object({
    execution: z
      .object({
        providerId: z
          .string()
          .trim()
          .min(1, "Choose a harness for the preferred model."),
        model: z.string().trim().min(1, "Choose a preferred model."),
        reasoningLevel: z.string().min(1),
        serviceTier: z.string().min(1).optional(),
        permissionMode: z.enum(["accept-edits", "auto", "full"]).nullable(),
      })
      .strict()
      .nullable(),
    workspace: z.enum(["checkout", "worktree"]),
    initialPrompt: z.string().max(8192),
  })
  .strict();

export type LaunchPreset = z.infer<typeof launchPresetSchema>;

export function emptyLaunchPreset(): LaunchPreset {
  return { execution: null, workspace: "checkout", initialPrompt: "" };
}

export function parseLaunchPreset(raw: string | null | undefined): LaunchPreset | null {
  if (!raw) return null;
  try {
    const parsed = launchPresetSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function buildBotDefaultEnvironment(input: {
  hostId: string | null;
  projectId: string | null;
  workspace?: "checkout" | "worktree";
}): NewThreadRequest["environment"] | undefined {
  if (!input.hostId) return undefined;
  if (!input.projectId) {
    return {
      type: "host",
      hostId: input.hostId,
      workspace: { type: "personal" },
    };
  }
  if (input.workspace === "worktree") {
    return {
      type: "host",
      hostId: input.hostId,
      workspace: {
        type: "managed-worktree",
        baseBranch: { kind: "default" },
      },
    };
  }
  return {
    type: "host",
    hostId: input.hostId,
    workspace: { type: "unmanaged", path: null },
  };
}

export function launchComposerSeeds(input: {
  providerId: string;
  model: string;
  reasoningLevel: string | null;
  launchPreset: LaunchPreset | null | undefined;
}): Partial<NewThreadComposerProps> {
  const preset = input.launchPreset;
  const execution = preset?.execution;
  const providerId = execution?.providerId || input.providerId;
  const model = execution?.model || input.model;
  const reasoningLevel = execution?.reasoningLevel || input.reasoningLevel;

  return {
    ...(preset?.initialPrompt ? { initialPrompt: preset.initialPrompt } : {}),
    ...(providerId ? { defaultProviderId: providerId } : {}),
    ...(model ? { defaultModel: model } : {}),
    ...(reasoningLevel
      ? {
          defaultReasoningLevel:
            reasoningLevel as NewThreadRequest["reasoningLevel"],
        }
      : {}),
    ...(execution?.serviceTier
      ? {
          defaultServiceTier:
            execution.serviceTier as NewThreadRequest["serviceTier"],
        }
      : {}),
    ...(execution?.permissionMode
      ? { defaultPermissionMode: execution.permissionMode }
      : {}),
  };
}
