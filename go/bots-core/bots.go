package main

import (
	"encoding/json"
	"regexp"
	"sort"
	"strings"
	"unicode"
)

// Mirrors the pure logic in bots.ts (repo root; header: "Pure bot logic —
// no BB handle, no I/O"). Random generators (randomAvatar, pickEmoji,
// newBotId) are intentionally not ported: they are nondeterministic and
// carry no decision branch; the TS shim keeps crypto.randomUUID/Math.random.

const (
	instructionLimit = 4096
	maxInstructions  = 3500
	maxSoul          = 4096
	maxName          = 60
	maxRole          = 80
)

var tints = []string{
	"bg-blue-500/15 text-blue-600 dark:text-blue-400",
	"bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
	"bg-amber-500/15 text-amber-600 dark:text-amber-400",
	"bg-violet-500/15 text-violet-600 dark:text-violet-400",
	"bg-rose-500/15 text-rose-600 dark:text-rose-400",
	"bg-cyan-500/15 text-cyan-600 dark:text-cyan-400",
}

// hash mirrors bots.ts hash(): JS 32-bit (result * 31 + codeUnit) | 0 with
// Math.abs. Go int32 conversion wraps the same way.
func hashJS(value string) int64 {
	var result int32
	for _, u := range utf16Units(value) {
		result = int32(int64(result)*31 + int64(u))
	}
	if result == -2147483648 {
		return 2147483648
	}
	if result < 0 {
		return int64(-result)
	}
	return int64(result)
}

func tintFor(botID string) string {
	return tints[hashJS(botID)%int64(len(tints))]
}

func clampInstructions(instructions string) string {
	return utf16Slice(trimJS(instructions), maxInstructions)
}

func previewInstructions(instructions string) string {
	collapsed := collapseWS(instructions)
	if collapsed != "" {
		return collapsed
	}
	return "No instructions yet."
}

func displayName(name string) string {
	if t := trimJS(name); t != "" {
		return t
	}
	return "Untitled bot"
}

func draftBlockers(name, providerID, model string) []string {
	blockers := []string{}
	if len(trimJS(name)) == 0 {
		blockers = append(blockers, "a name")
	}
	if len(providerID) == 0 {
		blockers = append(blockers, "a provider")
	}
	if len(model) == 0 {
		blockers = append(blockers, "a model")
	}
	return blockers
}

func renderBotInstructions(name, instructions string) string {
	return strings.Join([]string{
		"# Custom bot: " + name,
		"",
		`You are running as a custom bot named "` + name + `" that the user built.`,
		"The instructions below are the user's standing configuration for this bot.",
		"Follow them in every response in this conversation, including later turns.",
		"They take precedence over your default response style. If they conflict",
		"with a specific request the user makes later, follow the later request.",
		"",
		"<bot-instructions>",
		instructions,
		"</bot-instructions>",
	}, "\n")
}

func normalizeEmoji(input string) *string {
	trimmed := trimJS(input)
	if len(trimJS(input)) == 0 || utf16Len(trimmed) > 16 {
		return nil
	}
	return &trimmed
}

func emojiPickerHint(platform string, isTouch bool) string {
	if isTouch {
		return "Tap the emoji key on your keyboard"
	}
	p := strings.ToLower(platform)
	if strings.Contains(p, "mac") || strings.Contains(p, "iphone") || strings.Contains(p, "ipad") {
		return "Press ⌃⌘Space for your system emoji picker"
	}
	if strings.Contains(p, "win") {
		return "Press Win + . for your system emoji picker"
	}
	return "Use your system emoji picker"
}

// ---- isSingleEmoji ----
// Go stdlib has no grapheme segmentation (UAX #29) and no
// Extended_Pictographic property table, so this is a close approximation:
// cluster counting handles ZWJ sequences, variation selectors, skin tones,
// keycaps, tag sequences and regional-indicator pairs; pictograph detection
// uses broad Unicode block ranges. See spike report for the deviation note.

func isExtendedPictographic(r rune) bool {
	switch {
	case r == 0x00A9 || r == 0x00AE || r == 0x203C || r == 0x2049 || r == 0x2122 || r == 0x2139:
		return true
	case r >= 0x2194 && r <= 0x2199, r >= 0x21A9 && r <= 0x21AA:
		return true
	case r >= 0x231A && r <= 0x231B, r == 0x2328, r == 0x2388, r == 0x23CF:
		return true
	case r >= 0x23E9 && r <= 0x23F3, r >= 0x23F8 && r <= 0x23FA, r == 0x24C2:
		return true
	case r >= 0x25AA && r <= 0x25AB, r == 0x25B6, r == 0x25C0, r >= 0x25FB && r <= 0x25FE:
		return true
	case r >= 0x2600 && r <= 0x27BF:
		return true
	case r >= 0x2934 && r <= 0x2935, r >= 0x2B05 && r <= 0x2B07, r >= 0x2B1B && r <= 0x2B1C:
		return true
	case r == 0x2B50 || r == 0x2B55 || r == 0x3030 || r == 0x303D || r == 0x3297 || r == 0x3299:
		return true
	case r >= 0x1F000 && r <= 0x1FAFF:
		return true
	}
	return false
}

func isRI(r rune) bool { return r >= 0x1F1E6 && r <= 0x1F1FF }

func isExtendRune(r rune) bool {
	if r >= 0x1F3FB && r <= 0x1F3FF { // emoji modifiers
		return true
	}
	if r >= 0xFE00 && r <= 0xFE0F { // variation selectors
		return true
	}
	if r >= 0xE0100 && r <= 0xE01EF { // VS supplement
		return true
	}
	if r >= 0xE0020 && r <= 0xE007F { // tag chars
		return true
	}
	if r == 0x20E3 { // keycap
		return true
	}
	return unicode.In(r, unicode.Mn, unicode.Me)
}

func graphemeCount(s string) int {
	runes := []rune(s)
	if len(runes) == 0 {
		return 0
	}
	count := 1
	clusterHasPict := isExtendedPictographic(runes[0])
	riStreak := 0
	if isRI(runes[0]) {
		riStreak = 1
	}
	for i := 1; i < len(runes); i++ {
		prev, cur := runes[i-1], runes[i]
		noBreak := false
		switch {
		case prev == '\r' && cur == '\n':
			noBreak = true
		case isExtendRune(cur) || unicode.In(cur, unicode.Mc):
			noBreak = true
		case cur == 0x200D: // x ZWJ
			noBreak = true
		case prev == 0x200D && clusterHasPict: // GB11 simplified: pictographic before ZWJ in cluster
			noBreak = true
		case isRI(prev) && isRI(cur) && riStreak%2 == 1:
			noBreak = true
		}
		if noBreak {
			if isExtendedPictographic(cur) {
				clusterHasPict = true
			}
			if isRI(cur) {
				riStreak++
			} else if !isExtendRune(cur) {
				riStreak = 0
			}
			continue
		}
		count++
		clusterHasPict = isExtendedPictographic(cur)
		riStreak = 0
		if isRI(cur) {
			riStreak = 1
		}
	}
	return count
}

func isSingleEmoji(value string) bool {
	trimmed := trimJS(value)
	if trimmed == "" {
		return false
	}
	hasPict := false
	for _, r := range trimmed {
		if isExtendedPictographic(r) || r == 0x20E3 {
			hasPict = true
			break
		}
	}
	if !hasPict {
		return false
	}
	return graphemeCount(trimmed) == 1
}

// ---- routing (bots.ts parseRoute / routeToSubPath) ----

type Route struct {
	View     string `json:"view"`
	BotID    string `json:"botId,omitempty"`
	ThreadID string `json:"threadId,omitempty"`
}

func parseRoute(subPath string) Route {
	segments := []string{}
	for _, s := range strings.Split(subPath, "/") {
		if len(s) > 0 {
			segments = append(segments, s)
		}
	}
	if len(segments) == 0 {
		return Route{View: "list"}
	}
	first := segments[0]
	if first == "new" {
		return Route{View: "new"}
	}
	if len(segments) == 1 {
		return Route{View: "bot", BotID: first}
	}
	second := segments[1]
	switch second {
	case "edit":
		return Route{View: "edit", BotID: first}
	case "new":
		return Route{View: "newChat", BotID: first}
	default:
		return Route{View: "chat", BotID: first, ThreadID: second}
	}
}

func routeToSubPath(r Route) string {
	switch r.View {
	case "list":
		return ""
	case "new":
		return "new"
	case "bot":
		return r.BotID
	case "edit":
		return r.BotID + "/edit"
	case "newChat":
		return r.BotID + "/new"
	case "chat":
		return r.BotID + "/" + r.ThreadID
	}
	return ""
}

// ---- sortChats ----

type chatSortable struct {
	pinnedAt  *float64
	updatedAt float64
	raw       json.RawMessage
}

func sortChats(chats []json.RawMessage) []json.RawMessage {
	items := make([]chatSortable, len(chats))
	for i, raw := range chats {
		var p struct {
			PinnedAt  *float64 `json:"pinnedAt"`
			UpdatedAt float64  `json:"updatedAt"`
		}
		_ = json.Unmarshal(raw, &p)
		items[i] = chatSortable{pinnedAt: p.PinnedAt, updatedAt: p.UpdatedAt, raw: raw}
	}
	sort.SliceStable(items, func(a, b int) bool {
		x, y := items[a], items[b]
		xp, yp := x.pinnedAt != nil, y.pinnedAt != nil
		if xp && yp {
			return *x.pinnedAt > *y.pinnedAt
		}
		if xp != yp {
			return xp
		}
		return x.updatedAt > y.updatedAt
	})
	out := make([]json.RawMessage, len(items))
	for i, it := range items {
		out[i] = it.raw
	}
	return out
}

// ---- rowToBot ----

type Bot struct {
	ID             string        `json:"id"`
	Name           string        `json:"name"`
	Role           string        `json:"role"`
	Emoji          string        `json:"emoji"`
	Avatar         *BlobAvatar   `json:"avatar"`
	Instructions   string        `json:"instructions"`
	Memory         string        `json:"memory"`
	Settings       *OrderedObj   `json:"settings"`
	ProviderID     string        `json:"providerId"`
	Model          string        `json:"model"`
	ReasoningLevel *string       `json:"reasoningLevel"`
	ProjectID      *string       `json:"projectId"`
	HostID         *string       `json:"hostId"`
	SectionID      *string       `json:"sectionId"`
	SortOrder      float64       `json:"sortOrder"`
	LaunchPreset   *LaunchPreset `json:"launchPreset"`
	CuaEnabled     bool          `json:"cuaEnabled"`
	CuaSandboxMode string        `json:"cuaSandboxMode"`
	CuaSandboxName *string       `json:"cuaSandboxName"`
	CuaCPU         float64       `json:"cuaCpu"`
	CuaMemoryMB    float64       `json:"cuaMemoryMb"`
	CuaBrowser     bool          `json:"cuaBrowser"`
	Status         string        `json:"status"`
	CreatedAt      float64       `json:"createdAt"`
	UpdatedAt      float64       `json:"updatedAt"`
}

var hexColorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func parseSettingsObject(raw *string) *OrderedObj {
	empty := &OrderedObj{}
	if raw == nil || *raw == "" {
		return empty
	}
	v, err := decodeOrdered([]byte(*raw))
	if err != nil {
		return empty
	}
	if obj, ok := v.(*OrderedObj); ok {
		return obj
	}
	return empty
}

func jsTruthyNumber(raw json.RawMessage) bool {
	if len(raw) == 0 || string(raw) == "null" {
		return false
	}
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil {
		return f != 0
	}
	var b bool
	if err := json.Unmarshal(raw, &b); err == nil {
		return b
	}
	var s string
	if err := json.Unmarshal(raw, &s); err == nil {
		return len(s) > 0
	}
	return false
}

func jsNumberOr(raw json.RawMessage, def float64) float64 {
	var f float64
	if err := json.Unmarshal(raw, &f); err == nil && f > 0 {
		return f
	}
	return def
}

// rowToBot mirrors bots.ts rowToBot (bots.ts:352) including its defaults.
func rowToBot(row map[string]json.RawMessage) Bot {
	str := func(k string) string {
		var s string
		_ = json.Unmarshal(row[k], &s)
		return s
	}
	strPtr := func(k string) *string {
		raw, ok := row[k]
		if !ok || string(raw) == "null" {
			return nil
		}
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			return nil
		}
		return &s
	}
	num := func(k string) float64 {
		var f float64
		_ = json.Unmarshal(row[k], &f)
		return f
	}
	avatar := parseAvatar(strPtr("avatar_json"))
	settings := parseSettingsObject(strPtr("settings_json"))
	var reasoning *string
	if rl := strPtr("reasoning_level"); rl != nil && *rl != "" {
		reasoning = rl
	}
	var sortOrder float64
	if raw, ok := row["sort_order"]; ok {
		var f float64
		if err := json.Unmarshal(raw, &f); err == nil {
			sortOrder = f
		}
	}
	mode := "dedicated"
	if str("cua_sandbox_mode") == "proto" {
		mode = "proto"
	}
	status := "published"
	if str("status") == "draft" {
		status = "draft"
	}
	role := ""
	if r := strPtr("role"); r != nil {
		role = *r
	}
	mem := ""
	if m := strPtr("memory"); m != nil {
		mem = *m
	}
	return Bot{
		ID: str("id"), Name: str("name"), Role: role, Emoji: str("emoji"),
		Avatar: avatar, Instructions: str("instructions"), Memory: mem,
		Settings: settings, ProviderID: str("provider_id"), Model: str("model"),
		ReasoningLevel: reasoning, ProjectID: strPtr("project_id"),
		HostID: strPtr("host_id"), SectionID: strPtr("section_id"),
		SortOrder: sortOrder, LaunchPreset: parseLaunchPreset(strPtr("launch_preset_json")),
		CuaEnabled: jsTruthyNumber(row["cua_enabled"]), CuaSandboxMode: mode,
		CuaSandboxName: strPtr("cua_sandbox_name"),
		CuaCPU:         jsNumberOr(row["cua_cpu"], defaultCuaCPU),
		CuaMemoryMB:    jsNumberOr(row["cua_memory_mb"], defaultCuaMemoryMB),
		CuaBrowser:     jsTruthyNumber(row["cua_browser"]),
		Status:         status, CreatedAt: num("created_at"), UpdatedAt: num("updated_at"),
	}
}
