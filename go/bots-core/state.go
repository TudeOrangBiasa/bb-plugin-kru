package main

// Mirrors the pure functions in lib/state-store.ts. mirrorBotFiles there
// performs filesystem I/O and is NOT ported (stays in the TS shim).

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

const memoryLimitError = `MEMORY.md exceeds 3000 characters. Read it with bot_read_state({"target":"memory"}), condense it, then use bot_update_state({"target":"memory","action":"overwrite","content":"...","expectedSha256":"<sha256 from read>"}). The replacement must be at most 3000 characters.`

func sha256Hex(content string) string {
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:])
}

func validateMemory(content string) (string, error) {
	if utf16Len(content) > memoryMaxChars {
		return "", errors.New(memoryLimitError)
	}
	return content, nil
}

func memoryFacts(content string) []string {
	normalized := strings.ReplaceAll(content, "\r\n", "\n")
	facts := []string{}
	for _, line := range strings.Split(normalized, "\n") {
		if strings.HasPrefix(line, "- ") && utf16Len(line) > 2 {
			facts = append(facts, line[2:])
		}
	}
	return facts
}

func mutateMemory(content, action, fact string) (string, error) {
	normalizedFact := trimJS(fact)
	if normalizedFact == "" || strings.ContainsAny(normalizedFact, "\r\n") {
		return "", errors.New("A memory fact must be a single non-empty line")
	}
	line := "- " + normalizedFact
	if action == "append" {
		for _, f := range memoryFacts(content) {
			if f == normalizedFact {
				return content, nil
			}
		}
		next := content
		if content != "" && !strings.HasSuffix(content, "\n") {
			next += "\n"
		}
		next += line + "\n"
		if _, err := validateMemory(next); err != nil {
			return "", err
		}
		return next, nil
	}
	// forget: split keeping "\n" terminators like JS split(/(?<=\n)/)
	var out strings.Builder
	rest := content
	for len(rest) > 0 {
		idx := strings.IndexByte(rest, '\n')
		var part string
		if idx < 0 {
			part = rest
			rest = ""
		} else {
			part = rest[:idx+1]
			rest = rest[idx+1:]
		}
		stripped := part
		if strings.HasSuffix(stripped, "\n") {
			stripped = stripped[:len(stripped)-1]
			stripped = strings.TrimSuffix(stripped, "\r")
		}
		if stripped != line {
			out.WriteString(part)
		}
	}
	return out.String(), nil
}

// mutateSettings mirrors lib/state-store.ts mutateSettings, preserving JS
// object key order (overwrite keeps position, new keys append).
func mutateSettings(current *OrderedObj, action string, values *OrderedObj, keys []string) (*OrderedObj, string, error) {
	next := &OrderedObj{}
	for _, p := range current.Pairs {
		next.Pairs = append(next.Pairs, p)
	}
	if action == "set" {
		if values != nil {
			for _, p := range values.Pairs {
				next.Set(p.K, p.V)
			}
		}
	} else {
		drop := map[string]bool{}
		for _, k := range keys {
			drop[k] = true
		}
		kept := []Pair{}
		for _, p := range next.Pairs {
			if !drop[p.K] {
				kept = append(kept, p)
			}
		}
		next.Pairs = kept
	}
	serialized := stringifyIndent(next, 0) + "\n"
	if utf16Len(serialized) > settingsMaxChars {
		return nil, "", fmt.Errorf("settings.json exceeds %d characters", settingsMaxChars)
	}
	return next, serialized, nil
}

var docExtRe = regexp.MustCompile(`(?i)\.[a-z0-9]+$`)

func sanitizeDocFilename(raw string) (string, error) {
	base := trimJS(raw)
	if idx := strings.LastIndexAny(base, "/\\"); idx >= 0 {
		base = base[idx+1:]
	}
	var b strings.Builder
	for _, r := range base {
		if r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '.' || r == '_' || r == '-' {
			b.WriteRune(r)
		} else {
			b.WriteByte('-')
		}
	}
	cleaned := strings.TrimLeft(b.String(), ".")
	if cleaned == "" {
		return "", errors.New("Provide a valid filename (for example USER.md)")
	}
	if !docExtRe.MatchString(cleaned) {
		cleaned += ".md"
	}
	return utf16Slice(cleaned, 80), nil
}

func isSoulFilename(filename string) bool {
	lower := strings.ToLower(trimJS(filename))
	return lower == "soul.md" || lower == "instructions.md"
}

func isMemoryFilename(filename string) bool {
	return strings.ToLower(trimJS(filename)) == "memory.md"
}

func isSettingsFilename(filename string) bool {
	return strings.ToLower(trimJS(filename)) == "settings.json"
}
