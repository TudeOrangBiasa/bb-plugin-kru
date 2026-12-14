import { useEffect, useRef, useState } from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BotAvatar } from "@/components/BotAvatar";
import { EmojiPicker } from "@/components/EmojiPicker";
import { CuaPanel } from "@/components/CuaPanel";
import { ImportMarkdownDialog } from "@/components/ImportMarkdownDialog";
import { useBotsRpc, useQuery } from "@/components/use-query";
import { PANEL_PATH } from "@/components/panel-path";
import {
  displayName,
  draftBlockers,
  MAX_INSTRUCTIONS,
  MAX_NAME,
  MAX_ROLE,
  pickEmoji,
  randomAvatar,
  type BlobAvatar,
  type Bot,
  type BotDoc,
  type CuaSandboxMode,
  type LaunchPreset,
  type ReasoningLevel,
} from "@/bots";
import {
  DEFAULT_CUA_CPU,
  DEFAULT_CUA_MEMORY_MB,
  DEFAULT_CUA_SANDBOX_MODE,
  DOC_MAX_CHARS,
  MEMORY_MAX_CHARS,
  SETTINGS_MAX_CHARS,
} from "@/lib/cua-shared";
import { emptyLaunchPreset } from "@/lib/launch-preset";

const NO_PROJECT = "__none__";
const AUTO_HOST = "__auto__";
const MAIN_SECTION = "__main__";
const AUTOSAVE_DELAY_MS = 600;

type EditorTab = "bot" | "context" | "cua" | "projects";
type ContextSelection = "SOUL.md" | "MEMORY.md" | "settings.json" | `doc:${string}`;

interface DraftFields {
  name: string;
  role: string;
  emoji: string;
  avatar: BlobAvatar | null;
  instructions: string;
  memory: string;
  settingsJson: string;
  providerId: string;
  model: string;
  reasoningLevel: ReasoningLevel | null;
  projectId: string;
  hostId: string;
  sectionId: string;
  launchPreset: LaunchPreset;
  cuaEnabled: boolean;
  cuaSandboxMode: CuaSandboxMode;
  cuaSandboxName: string;
  cuaCpu: number;
  cuaMemoryMb: number;
  cuaBrowser: boolean;
}

type BotPatch = Partial<{
  name: string;
  role: string;
  emoji: string;
  avatar: BlobAvatar | null;
  instructions: string;
  memory: string;
  settings: Record<string, unknown>;
  providerId: string;
  model: string;
  reasoningLevel: ReasoningLevel | null;
  projectId: string | null;
  hostId: string | null;
  sectionId: string | null;
  launchPreset: LaunchPreset | null;
  cuaEnabled: boolean;
  cuaSandboxMode: CuaSandboxMode;
  cuaSandboxName: string | null;
  cuaCpu: number;
  cuaMemoryMb: number;
  cuaBrowser: boolean;
}>;

function diffDraft(
  base: DraftFields,
  current: DraftFields,
): { patch: BotPatch; nextBase: DraftFields } | null {
  const patch: BotPatch = {};
  const nextBase = { ...base };
  const trimmedName = current.name.trim();
  const trimmedRole = current.role.trim();

  if (trimmedName !== base.name) {
    patch.name = trimmedName;
    nextBase.name = trimmedName;
  }
  if (trimmedRole !== base.role) {
    patch.role = trimmedRole;
    nextBase.role = trimmedRole;
  }
  if (current.emoji !== base.emoji) {
    patch.emoji = current.emoji;
    nextBase.emoji = current.emoji;
  }
  if (JSON.stringify(current.avatar) !== JSON.stringify(base.avatar)) {
    patch.avatar = current.avatar;
    nextBase.avatar = current.avatar;
  }
  if (current.instructions !== base.instructions) {
    patch.instructions = current.instructions;
    nextBase.instructions = current.instructions;
  }
  if (current.memory !== base.memory) {
    patch.memory = current.memory;
    nextBase.memory = current.memory;
  }
  if (current.settingsJson !== base.settingsJson) {
    try {
      const parsed = JSON.parse(current.settingsJson) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        patch.settings = parsed as Record<string, unknown>;
        nextBase.settingsJson = current.settingsJson;
      }
    } catch {
      /* Defer invalid JSON until valid. */
    }
  }
  if (current.providerId !== base.providerId) {
    patch.providerId = current.providerId;
    nextBase.providerId = current.providerId;
  }
  if (current.model !== base.model) {
    patch.model = current.model;
    nextBase.model = current.model;
  }
  if (current.reasoningLevel !== base.reasoningLevel) {
    patch.reasoningLevel = current.reasoningLevel;
    nextBase.reasoningLevel = current.reasoningLevel;
  }
  if (current.projectId !== base.projectId) {
    patch.projectId =
      current.projectId === NO_PROJECT ? null : current.projectId;
    nextBase.projectId = current.projectId;
  }
  if (current.hostId !== base.hostId) {
    patch.hostId = current.hostId === AUTO_HOST ? null : current.hostId;
    nextBase.hostId = current.hostId;
  }
  if (current.sectionId !== base.sectionId) {
    patch.sectionId =
      current.sectionId === MAIN_SECTION ? null : current.sectionId;
    nextBase.sectionId = current.sectionId;
  }
  if (
    JSON.stringify(current.launchPreset) !== JSON.stringify(base.launchPreset)
  ) {
    const p = current.launchPreset;
    patch.launchPreset =
      p.execution || p.initialPrompt || p.workspace !== "checkout" ? p : null;
    nextBase.launchPreset = current.launchPreset;
  }
  if (current.cuaEnabled !== base.cuaEnabled) {
    patch.cuaEnabled = current.cuaEnabled;
    nextBase.cuaEnabled = current.cuaEnabled;
  }
  if (current.cuaSandboxMode !== base.cuaSandboxMode) {
    patch.cuaSandboxMode = current.cuaSandboxMode;
    nextBase.cuaSandboxMode = current.cuaSandboxMode;
  }
  if (current.cuaSandboxName.trim() !== base.cuaSandboxName) {
    patch.cuaSandboxName = current.cuaSandboxName.trim() || null;
    nextBase.cuaSandboxName = current.cuaSandboxName.trim();
  }
  if (current.cuaCpu !== base.cuaCpu) {
    patch.cuaCpu = current.cuaCpu;
    nextBase.cuaCpu = current.cuaCpu;
  }
  if (current.cuaMemoryMb !== base.cuaMemoryMb) {
    patch.cuaMemoryMb = current.cuaMemoryMb;
    nextBase.cuaMemoryMb = current.cuaMemoryMb;
  }
  if (current.cuaBrowser !== base.cuaBrowser) {
    patch.cuaBrowser = current.cuaBrowser;
    nextBase.cuaBrowser = current.cuaBrowser;
  }

  if (Object.keys(patch).length === 0) return null;
  return { patch, nextBase };
}

export function BotEditor({ botId }: { botId: string }) {
  const rpc = useBotsRpc();
  const navigate = useBbNavigate();

  const { data, error, reload } = useQuery(
    () => Promise.all([rpc.call("listOptions"), rpc.call("getBot", { botId })]),
    `editor:${botId}`,
  );

  const [tab, setTab] = useState<EditorTab>("bot");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [emoji, setEmoji] = useState(pickEmoji);
  const [avatar, setAvatar] = useState<BlobAvatar | null>(null);
  const [instructions, setInstructions] = useState("");
  const [memory, setMemory] = useState("");
  const [settingsJson, setSettingsJson] = useState("{}\n");
  const [providerId, setProviderId] = useState("");
  const [model, setModel] = useState("");
  const [reasoningLevel, setReasoningLevel] = useState<ReasoningLevel | null>(
    null,
  );
  const [projectId, setProjectId] = useState(NO_PROJECT);
  const [hostId, setHostId] = useState(AUTO_HOST);
  const [sectionId, setSectionId] = useState(MAIN_SECTION);
  const [launchPreset, setLaunchPreset] = useState<LaunchPreset>(emptyLaunchPreset);
  const [cuaEnabled, setCuaEnabled] = useState(false);
  const [cuaSandboxMode, setCuaSandboxMode] =
    useState<CuaSandboxMode>(DEFAULT_CUA_SANDBOX_MODE);
  const [cuaSandboxName, setCuaSandboxName] = useState("");
  const [cuaCpu, setCuaCpu] = useState(DEFAULT_CUA_CPU);
  const [cuaMemoryMb, setCuaMemoryMb] = useState(DEFAULT_CUA_MEMORY_MB);
  const [cuaBrowser, setCuaBrowser] = useState(false);

  const [contextDoc, setContextDoc] = useState<ContextSelection>("SOUL.md");
  const [docContentDraft, setDocContentDraft] = useState("");
  const [newDocName, setNewDocName] = useState("");
  const [addingDoc, setAddingDoc] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [newSectionName, setNewSectionName] = useState<string | null>(null);

  const [isSeeded, setIsSeeded] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");

  const options = data?.[0] ?? null;
  const bot = data?.[1].bot ?? null;
  const docs: BotDoc[] = data?.[1].docs ?? [];

  const savedRef = useRef<DraftFields | null>(null);
  const currentDraft: DraftFields = {
    name,
    role,
    emoji,
    avatar,
    instructions,
    memory,
    settingsJson,
    providerId,
    model,
    reasoningLevel,
    projectId,
    hostId,
    sectionId,
    launchPreset,
    cuaEnabled,
    cuaSandboxMode,
    cuaSandboxName,
    cuaCpu,
    cuaMemoryMb,
    cuaBrowser,
  };
  const draftRef = useRef<DraftFields>(currentDraft);
  draftRef.current = currentDraft;

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  async function runSave(): Promise<void> {
    while (savingRef.current !== null) {
      await savingRef.current.catch(() => {});
    }
    const base = savedRef.current;
    if (base === null) return;
    const diff = diffDraft(base, draftRef.current);
    if (diff === null) return;
    if (mountedRef.current) setSaveStatus("saving");
    const attempt = rpc
      .call("saveBot", { botId, patch: diff.patch })
      .then(() => {
        savedRef.current = diff.nextBase;
        if (mountedRef.current) setSaveStatus("saved");
      })
      .catch((cause) => {
        if (mountedRef.current) setSaveStatus("error");
        toast.error(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        savingRef.current = null;
      });
    savingRef.current = attempt;
    await attempt;
  }

  function flushPendingSave(): void {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    void runSave();
  }

  useEffect(() => {
    if (options === null || bot === null) return;
    if (!isSeeded) {
      const seededProviderId =
        bot.providerId !== ""
          ? bot.providerId
          : (options.providers.find((provider) => provider.available) ??
              options.providers[0])?.id ?? "";
      const seededHostId =
        bot.hostId ?? options.defaultHostId ?? AUTO_HOST;
      const formattedSettings = `${JSON.stringify(bot.settings ?? {}, null, 2)}\n`;
      const seededPreset = bot.launchPreset ?? emptyLaunchPreset();

      setName(bot.name);
      setRole(bot.role ?? "");
      setEmoji(bot.emoji);
      setAvatar(bot.avatar ?? null);
      setInstructions(bot.instructions);
      setMemory(bot.memory ?? "");
      setSettingsJson(formattedSettings);
      setProviderId(seededProviderId);
      setModel(bot.model);
      setReasoningLevel(bot.reasoningLevel);
      setProjectId(bot.projectId ?? NO_PROJECT);
      setHostId(seededHostId);
      setSectionId(bot.sectionId ?? MAIN_SECTION);
      setLaunchPreset(seededPreset);
      setCuaEnabled(Boolean(bot.cuaEnabled));
      setCuaSandboxMode(bot.cuaSandboxMode ?? DEFAULT_CUA_SANDBOX_MODE);
      setCuaSandboxName(bot.cuaSandboxName ?? "");
      setCuaCpu(bot.cuaCpu ?? DEFAULT_CUA_CPU);
      setCuaMemoryMb(bot.cuaMemoryMb ?? DEFAULT_CUA_MEMORY_MB);
      setCuaBrowser(Boolean(bot.cuaBrowser));

      savedRef.current = {
        name: bot.name,
        role: bot.role ?? "",
        emoji: bot.emoji,
        avatar: bot.avatar ?? null,
        instructions: bot.instructions,
        memory: bot.memory ?? "",
        settingsJson: formattedSettings,
        providerId: bot.providerId,
        model: bot.model,
        reasoningLevel: bot.reasoningLevel,
        projectId: bot.projectId ?? NO_PROJECT,
        hostId: bot.hostId ?? AUTO_HOST,
        sectionId: bot.sectionId ?? MAIN_SECTION,
        launchPreset: seededPreset,
        cuaEnabled: Boolean(bot.cuaEnabled),
        cuaSandboxMode: bot.cuaSandboxMode ?? DEFAULT_CUA_SANDBOX_MODE,
        cuaSandboxName: bot.cuaSandboxName ?? "",
        cuaCpu: bot.cuaCpu ?? DEFAULT_CUA_CPU,
        cuaMemoryMb: bot.cuaMemoryMb ?? DEFAULT_CUA_MEMORY_MB,
        cuaBrowser: Boolean(bot.cuaBrowser),
      };
      setIsSeeded(true);
    }
  }, [options, bot, isSeeded]);

  // Keep local Context fields synced when importMarkdownFiles or importFromMachine reloads data.
  function syncFromImported() {
    setIsSeeded(false);
    reload();
  }

  const selectedExtraDoc = contextDoc.startsWith("doc:")
    ? docs.find((d) => `doc:${d.id}` === contextDoc) ?? null
    : null;

  useEffect(() => {
    if (selectedExtraDoc) {
      setDocContentDraft(selectedExtraDoc.content);
    }
  }, [selectedExtraDoc?.id, selectedExtraDoc?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const models = useQuery(
    () =>
      providerId === ""
        ? Promise.resolve({ models: [] })
        : rpc.call("listModels", { providerId }),
    `models:${providerId}`,
  );

  const available = models.data?.models ?? [];
  useEffect(() => {
    if (models.isLoading || models.data === null) return;
    if (available.length === 0) {
      setModel("");
      setReasoningLevel(null);
      return;
    }
    if (available.some((candidate) => candidate.id === model)) return;
    const preferred =
      available.find((candidate) => candidate.isDefault) ?? available[0]!;
    setModel(preferred.id);
    setReasoningLevel(preferred.defaultReasoningEffort);
  }, [available, models.isLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isSeeded) return;
    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      void runSave();
    }, AUTOSAVE_DELAY_MS);
    return () => {
      if (debounceRef.current !== null) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isSeeded,
    name,
    role,
    emoji,
    avatar,
    instructions,
    memory,
    settingsJson,
    providerId,
    model,
    reasoningLevel,
    projectId,
    hostId,
    sectionId,
    launchPreset,
    cuaEnabled,
    cuaSandboxMode,
    cuaSandboxName,
    cuaCpu,
    cuaMemoryMb,
    cuaBrowser,
  ]);

  useEffect(() => {
    window.addEventListener("blur", flushPendingSave);
    return () => {
      window.removeEventListener("blur", flushPendingSave);
      flushPendingSave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error !== null) {
    return <p className="text-sm text-destructive">{error}</p>;
  }
  if (options === null) {
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }
  if (bot === null) {
    return <p className="text-sm text-muted-foreground">This bot was deleted.</p>;
  }

  const selectedModel = available.find((candidate) => candidate.id === model);
  const isDraft = bot.status === "draft";

  const currentBot: Bot = {
    ...bot,
    name: name.trim(),
    role: role.trim(),
    emoji,
    avatar,
    instructions,
    memory,
    providerId,
    model,
    reasoningLevel,
    projectId: projectId === NO_PROJECT ? null : projectId,
    hostId: hostId === AUTO_HOST ? null : hostId,
    sectionId: sectionId === MAIN_SECTION ? null : sectionId,
    launchPreset,
    cuaEnabled,
    cuaSandboxMode,
    cuaSandboxName: cuaSandboxName.trim() || null,
    cuaCpu,
    cuaMemoryMb,
    cuaBrowser,
  };
  const blockers = isDraft ? draftBlockers(currentBot) : [];
  const nameBlocked = isDraft && blockers.includes("a name");
  const modelBlocked = isDraft && blockers.includes("a model");

  const hosts = options.hosts ?? [];
  const sections = options.sections ?? [];

  async function publish() {
    setIsBusy(true);
    try {
      flushPendingSave();
      await runSave();
      await rpc.call("publishBot", { botId });
      toast.success("Bot published");
      navigate.toPluginPanel(PANEL_PATH, { subPath: botId, replace: true });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIsBusy(false);
    }
  }

  async function removeDraft() {
    setIsBusy(true);
    try {
      await rpc.call("deleteBot", { botId });
      navigate.toPluginPanel(PANEL_PATH, { subPath: "", replace: true });
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
      setIsBusy(false);
    }
  }

  async function saveAndClose() {
    setIsBusy(true);
    try {
      flushPendingSave();
      await runSave();
      navigate.toPluginPanel(PANEL_PATH, { subPath: botId, replace: true });
    } finally {
      setIsBusy(false);
    }
  }

  async function createInlineSection() {
    const trimmed = newSectionName?.trim();
    if (!trimmed) return;
    try {
      const sec = await rpc.call("createSection", { name: trimmed });
      setSectionId(sec.id);
      setNewSectionName(null);
      reload();
      toast.success(`Section "${sec.name}" created`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function createExtraDoc() {
    const trimmed = newDocName.trim();
    if (!trimmed) return;
    try {
      const res = await rpc.call("saveDoc", {
        botId,
        filename: trimmed,
        content: `# ${trimmed}\n\n`,
        enabled: true,
      });
      setNewDocName("");
      setAddingDoc(false);
      setContextDoc(`doc:${res.doc.id}`);
      setDocContentDraft(res.doc.content);
      reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function saveCurrentExtraDoc() {
    if (!selectedExtraDoc) return;
    try {
      await rpc.call("saveDoc", {
        botId,
        filename: selectedExtraDoc.filename,
        content: docContentDraft,
        enabled: selectedExtraDoc.enabled,
      });
      toast.success(`Saved ${selectedExtraDoc.filename}`);
      reload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function removeExtraDoc(doc: BotDoc) {
    try {
      await rpc.call("deleteDoc", { botId, docId: doc.id });
      setContextDoc("SOUL.md");
      reload();
      toast.success(`Deleted ${doc.filename}`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause));
    }
  }

  let settingsJsonInvalid = false;
  if (contextDoc === "settings.json") {
    try {
      const parsed = JSON.parse(settingsJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        settingsJsonInvalid = true;
      }
    } catch {
      settingsJsonInvalid = true;
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium">
          {isDraft ? "Set up bot" : "Edit bot"}
        </h2>
        <span className="text-xs text-muted-foreground">
          {saveStatus === "saving"
            ? "Saving…"
            : saveStatus === "saved"
              ? "Saved ✓"
              : saveStatus === "error"
                ? "Save failed — retrying on next edit"
                : null}
        </span>
      </div>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor="bot-name">Identity</Label>
          {nameBlocked ? (
            <span className="text-xs text-destructive">Name required</span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EmojiPicker
            value={emoji}
            onChange={setEmoji}
            avatar={avatar}
            onAvatarChange={setAvatar}
          >
            <button
              type="button"
              aria-label="Change icon"
              className="cursor-pointer rounded-lg hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <BotAvatar botId={bot.id} emoji={emoji} avatar={avatar} />
            </button>
          </EmojiPicker>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              avatar ? setAvatar(randomAvatar()) : setEmoji(pickEmoji())
            }
          >
            Shuffle icon
          </Button>
          <Input
            id="bot-name"
            className="min-w-36 flex-1"
            value={name}
            maxLength={MAX_NAME}
            placeholder="Pirate"
            onChange={(event) => setName(event.target.value)}
          />
          <Input
            id="bot-role"
            aria-label="Role"
            className="w-40"
            value={role}
            maxLength={MAX_ROLE}
            placeholder="Role (e.g. Operator)"
            onChange={(event) => setRole(event.target.value)}
          />
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Bot configuration sections"
        className="flex gap-1 border-b border-border"
      >
        {(
          [
            { id: "bot", label: "Bot" },
            {
              id: "context",
              label: `Context${docs.length ? ` · ${docs.length + 2}` : ""}`,
            },
            {
              id: "cua",
              label: `Computer (CUA)${cuaEnabled ? " · On" : ""}`,
            },
            { id: "projects", label: "Projects" },
          ] as const
        ).map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
            className={`rounded-t px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === entry.id
                ? "border-b-2 border-primary text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab === "bot" ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bot-machine">Machine</Label>
              <Select value={hostId} onValueChange={setHostId}>
                <SelectTrigger id="bot-machine">
                  <SelectValue placeholder="Select machine" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO_HOST}>Auto (BB default)</SelectItem>
                  {hosts.map((host) => (
                    <SelectItem key={host.id} value={host.id}>
                      {host.name}
                      {host.connected ? "" : " (offline)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bot-section">Section</Label>
              <Select
                value={sectionId}
                onValueChange={(next) => {
                  if (next === "__create_section__") {
                    setNewSectionName("");
                  } else {
                    setNewSectionName(null);
                    setSectionId(next);
                  }
                }}
              >
                <SelectTrigger id="bot-section">
                  <SelectValue placeholder="Main" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={MAIN_SECTION}>Main</SelectItem>
                  {sections.map((sec) => (
                    <SelectItem key={sec.id} value={sec.id}>
                      {sec.name}
                    </SelectItem>
                  ))}
                  <SelectItem value="__create_section__">
                    + Create new section…
                  </SelectItem>
                </SelectContent>
              </Select>
              {newSectionName !== null ? (
                <div className="flex gap-1.5 pt-1">
                  <Input
                    className="h-7 text-xs"
                    placeholder="Section name"
                    value={newSectionName}
                    onChange={(e) => setNewSectionName(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-7"
                    onClick={() => void createInlineSection()}
                  >
                    Add
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7"
                    onClick={() => setNewSectionName(null)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <Label htmlFor="bot-provider">Provider</Label>
              <Select value={providerId} onValueChange={setProviderId}>
                <SelectTrigger id="bot-provider">
                  <SelectValue placeholder="Select a provider" />
                </SelectTrigger>
                <SelectContent>
                  {options.providers.map((provider) => (
                    <SelectItem
                      key={provider.id}
                      value={provider.id}
                      disabled={!provider.available}
                    >
                      {provider.displayName}
                      {provider.available ? "" : " (unavailable)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between">
                <Label htmlFor="bot-model">Model</Label>
                {modelBlocked ? (
                  <span className="text-xs text-destructive">Required</span>
                ) : null}
              </div>
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger id="bot-model">
                  <SelectValue placeholder="Select a model" />
                </SelectTrigger>
                <SelectContent>
                  {available.map((candidate) => (
                    <SelectItem key={candidate.id} value={candidate.id}>
                      {candidate.displayName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bot-reasoning">Reasoning</Label>
              <Select
                value={reasoningLevel ?? ""}
                onValueChange={(next) =>
                  setReasoningLevel(next as ReasoningLevel)
                }
              >
                <SelectTrigger id="bot-reasoning">
                  <SelectValue placeholder="Default" />
                </SelectTrigger>
                <SelectContent>
                  {(selectedModel?.reasoningEfforts ?? []).map((effort) => (
                    <SelectItem key={effort} value={effort}>
                      {effort}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bot-workspace">Project workspace</Label>
              <Select
                value={launchPreset.workspace}
                onValueChange={(next) =>
                  setLaunchPreset((p) => ({
                    ...p,
                    workspace: next as "checkout" | "worktree",
                  }))
                }
              >
                <SelectTrigger id="bot-workspace">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="checkout">Project checkout</SelectItem>
                  <SelectItem value="worktree">Fresh worktree</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 border-t border-border pt-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="bot-permission">Default permission mode</Label>
              <Select
                value={launchPreset.execution?.permissionMode ?? "__project__"}
                onValueChange={(next) =>
                  setLaunchPreset((p) => ({
                    ...p,
                    execution:
                      next === "__project__"
                        ? null
                        : {
                            providerId: providerId || "codex",
                            model: model || "default",
                            reasoningLevel: reasoningLevel || "medium",
                            permissionMode: next as
                              | "accept-edits"
                              | "auto"
                              | "full",
                          },
                  }))
                }
              >
                <SelectTrigger id="bot-permission">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__project__">Project default</SelectItem>
                  <SelectItem value="accept-edits">Accept edits</SelectItem>
                  <SelectItem value="auto">Auto</SelectItem>
                  <SelectItem value="full">Full autonomy</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="bot-starter-prompt">Starter prompt</Label>
              <Textarea
                id="bot-starter-prompt"
                rows={2}
                value={launchPreset.initialPrompt}
                maxLength={8192}
                placeholder="Optional prompt prefilled when starting a new conversation…"
                onChange={(e) =>
                  setLaunchPreset((p) => ({
                    ...p,
                    initialPrompt: e.target.value,
                  }))
                }
              />
            </div>
          </div>
        </div>
      ) : null}

      {tab === "context" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={contextDoc}
                onValueChange={(v) => setContextDoc(v as ContextSelection)}
              >
                <SelectTrigger className="h-8 w-56 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SOUL.md">
                    Instructions · SOUL.md
                  </SelectItem>
                  <SelectItem value="MEMORY.md">Memory · MEMORY.md</SelectItem>
                  <SelectItem value="settings.json">
                    Settings · settings.json
                  </SelectItem>
                  {docs.map((doc) => (
                    <SelectItem key={doc.id} value={`doc:${doc.id}`}>
                      Doc · {doc.filename}
                      {doc.enabled ? "" : " (disabled)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setAddingDoc((v) => !v)}
              >
                + New .md
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setImportOpen(true)}
              >
                Import .md…
              </Button>
            </div>

            <span className="text-xs text-muted-foreground">
              {contextDoc === "SOUL.md"
                ? `${instructions.length} / ${MAX_INSTRUCTIONS}`
                : contextDoc === "MEMORY.md"
                  ? `${memory.length} / ${MEMORY_MAX_CHARS}`
                  : contextDoc === "settings.json"
                    ? `${settingsJson.length} / ${SETTINGS_MAX_CHARS}`
                    : `${docContentDraft.length} / ${DOC_MAX_CHARS}`}
            </span>
          </div>

          {addingDoc ? (
            <div className="flex items-center gap-2 rounded-md border border-border p-2">
              <Input
                className="h-8 text-xs font-mono"
                placeholder="USER.md, AGENTS.md, TOOLS.md…"
                value={newDocName}
                onChange={(e) => setNewDocName(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                onClick={() => void createExtraDoc()}
              >
                Create
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setAddingDoc(false)}
              >
                Cancel
              </Button>
            </div>
          ) : null}

          {contextDoc === "SOUL.md" ? (
            <div className="space-y-1.5">
              <Label htmlFor="bot-instructions">
                Instructions (SOUL.md)
              </Label>
              <Textarea
                id="bot-instructions"
                value={instructions}
                rows={11}
                maxLength={MAX_INSTRUCTIONS}
                placeholder="Always answer in exaggerated pirate speak. Never break character."
                onChange={(event) => setInstructions(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Injected into every turn of this bot&apos;s chats.
              </p>
            </div>
          ) : contextDoc === "MEMORY.md" ? (
            <div className="space-y-1.5">
              <Label htmlFor="bot-memory">Durable Memory (MEMORY.md)</Label>
              <Textarea
                id="bot-memory"
                className="font-mono text-xs"
                value={memory}
                rows={11}
                maxLength={MEMORY_MAX_CHARS}
                placeholder="- User prefers concise Indonesian summaries."
                onChange={(event) => setMemory(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Durable facts up to 3,000 chars. The bot can read and update
                this itself via <code>bot_read_state</code> and{" "}
                <code>bot_update_state</code>.
              </p>
            </div>
          ) : contextDoc === "settings.json" ? (
            <div className="space-y-1.5">
              <Label htmlFor="bot-settings-json">
                Structured Settings (settings.json)
              </Label>
              <Textarea
                id="bot-settings-json"
                className="font-mono text-xs"
                value={settingsJson}
                rows={11}
                maxLength={SETTINGS_MAX_CHARS}
                onChange={(event) => setSettingsJson(event.target.value)}
              />
              {settingsJsonInvalid ? (
                <p className="text-xs text-destructive">
                  Must be a valid JSON object to save.
                </p>
              ) : null}
            </div>
          ) : selectedExtraDoc ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium">
                  {selectedExtraDoc.filename}
                </span>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={selectedExtraDoc.enabled}
                      onChange={(e) => {
                        void rpc
                          .call("toggleDoc", {
                            botId,
                            docId: selectedExtraDoc.id,
                            enabled: e.target.checked,
                          })
                          .then(() => reload());
                      }}
                    />
                    Active in prompt
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void saveCurrentExtraDoc()}
                  >
                    Save doc
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => void removeExtraDoc(selectedExtraDoc)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
              <Textarea
                className="font-mono text-xs"
                rows={11}
                maxLength={DOC_MAX_CHARS}
                value={docContentDraft}
                onChange={(e) => setDocContentDraft(e.target.value)}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "cua" ? (
        <CuaPanel
          botId={botId}
          cuaEnabled={cuaEnabled}
          onCuaEnabledChange={(next) => {
            setCuaEnabled(next);
            if (next && hostId === AUTO_HOST && options.defaultHostId) {
              setHostId(options.defaultHostId);
            }
          }}
          cuaSandboxMode={cuaSandboxMode}
          onCuaSandboxModeChange={setCuaSandboxMode}
          cuaSandboxName={cuaSandboxName}
          onCuaSandboxNameChange={setCuaSandboxName}
          cuaCpu={cuaCpu}
          onCuaCpuChange={setCuaCpu}
          cuaMemoryMb={cuaMemoryMb}
          onCuaMemoryMbChange={setCuaMemoryMb}
          cuaBrowser={cuaBrowser}
          onCuaBrowserChange={setCuaBrowser}
        />
      ) : null}

      {tab === "projects" ? (
        <div className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="bot-project">Default Project</Label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger id="bot-project">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_PROJECT}>
                  No project — just chat
                </SelectItem>
                {options.projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Connect this bot to a BB project for repository context, or leave
              projectless for general conversations and CUA tasks.
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2 pt-2">
        {isDraft ? (
          <>
            <span
              title={
                blockers.length > 0
                  ? `Missing: ${blockers.join(", ")}`
                  : undefined
              }
            >
              <Button
                disabled={blockers.length > 0 || isBusy}
                onClick={() => void publish()}
              >
                Publish bot
              </Button>
            </span>
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={isBusy}
              onClick={() => setDeleteDialogOpen(true)}
            >
              Delete draft
            </Button>
            <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Delete {displayName(currentBot)}?</DialogTitle>
                  <DialogDescription>
                    This draft was never published, so nothing else changes.
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="outline">Cancel</Button>
                  </DialogClose>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      setDeleteDialogOpen(false);
                      void removeDraft();
                    }}
                  >
                    Delete
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        ) : (
          <Button disabled={isBusy} onClick={() => void saveAndClose()}>
            Save
          </Button>
        )}
      </div>

      <ImportMarkdownDialog
        botId={botId}
        hosts={hosts}
        defaultHostId={
          hostId === AUTO_HOST ? options.defaultHostId : hostId
        }
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={syncFromImported}
      />
    </div>
  );
}
