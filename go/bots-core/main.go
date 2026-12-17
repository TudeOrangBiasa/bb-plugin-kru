// bots-core: Go spike port of the bb-plugin-bots pure core.
// Each subcommand reads one JSON object from stdin and writes the TS
// function's return value as JSON to stdout. Domain errors (TS `throw`)
// print {"error":"..."} to stdout and exit 1; bad input/usage exits 2.
// The binary spawns nothing, reads no files, and has no service loop.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"
)

// stdinLimitBytes bounds stdin for every subcommand. It is a var so
// tests can shrink it. Oversize input is a domain error (exit 1,
// {"error":...}) raised in run() before dispatch, so no partial stdout
// is ever produced for a batch. The shim enforces the same bound
// before spawning.
var stdinLimitBytes int64 = 16 * 1024 * 1024

type domainError struct{ msg string }

func (e *domainError) Error() string { return e.msg }

func derr(format string, args ...any) error {
	return &domainError{msg: fmt.Sprintf(format, args...)}
}

func run(cmd string, in []byte) ([]byte, int) {
	if int64(len(in)) > stdinLimitBytes {
		return marshalJSONNoEscape(map[string]string{
			"error": fmt.Sprintf("stdin exceeds %d byte limit", stdinLimitBytes),
		}), 1
	}
	out, err := dispatch(cmd, in)
	if err != nil {
		if de, ok := err.(*domainError); ok {
			return marshalJSONNoEscape(map[string]string{"error": de.msg}), 1
		}
		return marshalJSONNoEscape(map[string]string{"error": err.Error()}), 2
	}
	return out, 0
}

func dec(in []byte, v any) error {
	in = []byte(strings.TrimSpace(string(in)))
	if len(in) == 0 {
		in = []byte("{}")
	}
	if err := json.Unmarshal(in, v); err != nil {
		return fmt.Errorf("invalid input: %w", err)
	}
	return nil
}

func emit(v any) ([]byte, error) {
	if v == nil {
		return []byte("null"), nil
	}
	return marshalJSONNoEscape(v), nil
}

func dispatch(cmd string, in []byte) ([]byte, error) {
	switch cmd {
	case "parse-route":
		var i struct {
			SubPath string `json:"subPath"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(parseRoute(i.SubPath))
	case "route-to-sub-path":
		var i struct {
			Route Route `json:"route"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(routeToSubPath(i.Route))
	case "draft-blockers":
		var i struct {
			Bot struct {
				Name       string `json:"name"`
				ProviderID string `json:"providerId"`
				Model      string `json:"model"`
			} `json:"bot"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(draftBlockers(i.Bot.Name, i.Bot.ProviderID, i.Bot.Model))
	case "display-name":
		var i struct {
			Name string `json:"name"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(displayName(i.Name))
	case "clamp-instructions":
		var i struct {
			Instructions string `json:"instructions"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(clampInstructions(i.Instructions))
	case "preview-instructions":
		var i struct {
			Instructions string `json:"instructions"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(previewInstructions(i.Instructions))
	case "render-bot-instructions":
		var i struct {
			Bot struct {
				Name         string `json:"name"`
				Instructions string `json:"instructions"`
			} `json:"bot"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(renderBotInstructions(i.Bot.Name, i.Bot.Instructions))
	case "parse-avatar":
		var i struct {
			Value *string `json:"value"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(parseAvatar(i.Value))
	case "row-to-bot":
		var i struct {
			Row map[string]json.RawMessage `json:"row"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(rowToBot(i.Row))
	case "row-to-bot-batch":
		// Bare JSON array of DB rows on stdin, bare JSON array of
		// rowToBot results in input order on stdout. Each element goes
		// through the same rowToBot as the single case, so per-row
		// semantics (including never throwing on weird rows) are
		// identical. Malformed top-level input fails the whole batch
		// (exit 2); the shim then falls back to TypeScript for all rows.
		var rows []map[string]json.RawMessage
		if err := dec(in, &rows); err != nil {
			return nil, err
		}
		bots := make([]Bot, 0, len(rows))
		for _, row := range rows {
			bots = append(bots, rowToBot(row))
		}
		return emit(bots)
	case "sort-chats":
		var i struct {
			Chats []json.RawMessage `json:"chats"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		if i.Chats == nil {
			i.Chats = []json.RawMessage{}
		}
		return emit(sortChats(i.Chats))
	case "tint-for":
		var i struct {
			BotID string `json:"botId"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(tintFor(i.BotID))
	case "normalize-emoji":
		var i struct {
			Input string `json:"input"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(normalizeEmoji(i.Input))
	case "is-single-emoji":
		var i struct {
			Value string `json:"value"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(isSingleEmoji(i.Value))
	case "emoji-picker-hint":
		var i struct {
			Platform string `json:"platform"`
			IsTouch  bool   `json:"isTouch"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(emojiPickerHint(i.Platform, i.IsTouch))
	case "parse-launch-preset":
		var i struct {
			Raw *string `json:"raw"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(parseLaunchPreset(i.Raw))
	case "empty-launch-preset":
		return emit(emptyLaunchPreset())
	case "build-default-environment":
		var i struct {
			HostID    *string `json:"hostId"`
			ProjectID *string `json:"projectId"`
			Workspace *string `json:"workspace"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		env := buildBotDefaultEnvironment(i.HostID, i.ProjectID, i.Workspace)
		if env == nil {
			return []byte("null"), nil
		}
		return emit(env)
	case "launch-composer-seeds":
		var i struct {
			ProviderID     string        `json:"providerId"`
			Model          string        `json:"model"`
			ReasoningLevel *string       `json:"reasoningLevel"`
			LaunchPreset   *LaunchPreset `json:"launchPreset"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(launchComposerSeeds(i.ProviderID, i.Model, i.ReasoningLevel, i.LaunchPreset))
	case "build-agent-instructions":
		var i struct {
			Bot      Bot        `json:"bot"`
			Docs     []docInput `json:"docs"`
			HostName *string    `json:"hostName"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(buildBotAgentInstructions(i.Bot, i.Docs, i.HostName))
	case "sha256":
		var i struct {
			Content string `json:"content"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(sha256Hex(i.Content))
	case "validate-memory":
		var i struct {
			Content string `json:"content"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		v, err := validateMemory(i.Content)
		if err != nil {
			return nil, derr("%s", err.Error())
		}
		return emit(v)
	case "memory-facts":
		var i struct {
			Content string `json:"content"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(memoryFacts(i.Content))
	case "mutate-memory":
		var i struct {
			Content string `json:"content"`
			Action  string `json:"action"`
			Fact    string `json:"fact"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		v, err := mutateMemory(i.Content, i.Action, i.Fact)
		if err != nil {
			return nil, derr("%s", err.Error())
		}
		return emit(v)
	case "mutate-settings":
		var i struct {
			Current json.RawMessage `json:"current"`
			Action  string          `json:"action"`
			Values  json.RawMessage `json:"values"`
			Keys    []string        `json:"keys"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		current, err := settingsObj(i.Current)
		if err != nil {
			return nil, err
		}
		var values *OrderedObj
		if len(i.Values) > 0 && string(i.Values) != "null" {
			values, err = settingsObj(i.Values)
			if err != nil {
				return nil, err
			}
		}
		next, serialized, err := mutateSettings(current, i.Action, values, i.Keys)
		if err != nil {
			return nil, derr("%s", err.Error())
		}
		return emit(map[string]any{"settings": next, "serialized": serialized})
	case "sanitize-doc-filename":
		var i struct {
			Raw string `json:"raw"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		v, err := sanitizeDocFilename(i.Raw)
		if err != nil {
			return nil, derr("%s", err.Error())
		}
		return emit(v)
	case "filename-kind":
		var i struct {
			Filename string `json:"filename"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(map[string]bool{
			"soul":     isSoulFilename(i.Filename),
			"memory":   isMemoryFilename(i.Filename),
			"settings": isSettingsFilename(i.Filename),
		})
	case "sanitize-sandbox-name":
		var i struct {
			Raw string `json:"raw"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(sanitizeSandboxName(i.Raw))
	case "resolve-sandbox-name":
		var i struct {
			BotID      string  `json:"botId"`
			Mode       string  `json:"mode"`
			CustomName *string `json:"customName"`
		}
		if err := dec(in, &i); err != nil {
			return nil, err
		}
		return emit(resolveSandboxName(i.BotID, i.Mode, i.CustomName))
	default:
		return nil, fmt.Errorf("unknown command: %s", cmd)
	}
}

func settingsObj(raw json.RawMessage) (*OrderedObj, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return &OrderedObj{}, nil
	}
	return decodeOrderedObj(raw)
}

var usage = "usage: bots-core <subcommand>  (JSON on stdin, JSON on stdout)\n" +
	"commands: " + strings.Join(commandNames, " ") + "\n"

var commandNames = []string{
	"parse-route", "route-to-sub-path", "draft-blockers", "display-name",
	"clamp-instructions", "preview-instructions", "render-bot-instructions",
	"parse-avatar", "row-to-bot", "row-to-bot-batch", "sort-chats", "tint-for", "normalize-emoji",
	"is-single-emoji", "emoji-picker-hint", "parse-launch-preset",
	"empty-launch-preset", "build-default-environment", "launch-composer-seeds",
	"build-agent-instructions", "sha256", "validate-memory", "memory-facts",
	"mutate-memory", "mutate-settings", "sanitize-doc-filename", "filename-kind",
	"sanitize-sandbox-name", "resolve-sandbox-name",
}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprint(os.Stderr, usage)
		os.Exit(2)
	}
	in, err := io.ReadAll(io.LimitReader(os.Stdin, stdinLimitBytes+1))
	if err != nil {
		fmt.Fprintln(os.Stderr, "read stdin:", err)
		os.Exit(2)
	}
	out, code := run(os.Args[1], in)
	os.Stdout.Write(out)
	os.Stdout.Write([]byte("\n"))
	os.Exit(code)
}
