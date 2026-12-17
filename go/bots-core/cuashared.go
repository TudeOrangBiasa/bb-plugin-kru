package main

import "strings"

// Mirrors lib/cua-shared.ts pure helpers.

const (
	defaultCuaCPU      = 2
	defaultCuaMemoryMB = 2048
	memoryMaxChars     = 3000
	settingsMaxChars   = 16384
	docMaxChars        = 32768
)

// sanitizeSandboxName mirrors lib/cua-shared.ts sanitizeSandboxName.
func sanitizeSandboxName(raw string) string {
	lower := strings.ToLower(trimJS(raw))
	var b strings.Builder
	prevDash := false
	for _, r := range lower {
		if r >= 'a' && r <= 'z' || r >= '0' && r <= '9' {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash {
			b.WriteByte('-')
			prevDash = true
		}
	}
	cleaned := strings.Trim(b.String(), "-")
	runes := []rune(cleaned)
	if len(runes) > 32 {
		runes = runes[:32]
	}
	cleaned = string(runes)
	if len(cleaned) >= 2 && cleaned[0] >= 'a' && cleaned[0] <= 'z' || len(cleaned) >= 2 && cleaned[0] >= '0' && cleaned[0] <= '9' {
		return cleaned
	}
	return "bot-sandbox"
}

// resolveSandboxName mirrors lib/cua-shared.ts resolveSandboxName.
func resolveSandboxName(botID, mode string, customName *string) string {
	if mode == "proto" {
		return "proto"
	}
	if customName != nil && trimJS(*customName) != "" {
		return sanitizeSandboxName(*customName)
	}
	suffix := utf16Slice(strings.TrimPrefix(botID, "bot_"), 10)
	suffix = strings.ToLower(suffix)
	return sanitizeSandboxName("bot-" + suffix)
}
