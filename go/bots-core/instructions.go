package main

import (
	"fmt"
	"strings"
)

// Mirrors lib/bot-instructions.ts buildBotAgentInstructions (+ excerpt).

const maxAgentInstructions = 24000

const truncSuffix = "\n[Truncated: call bot_read_state for full content.]"

func excerpt(text string, budget int) string {
	if budget <= 0 {
		return ""
	}
	if utf16Len(text) <= budget {
		return text
	}
	if budget <= utf16Len(truncSuffix) {
		return utf16Slice(text, budget)
	}
	return utf16Slice(text, budget-utf16Len(truncSuffix)) + truncSuffix
}

type docInput struct {
	Filename string `json:"filename"`
	Content  string `json:"content"`
	Enabled  bool   `json:"enabled"`
}

func buildBotAgentInstructions(bot Bot, docs []docInput, hostName *string) string {
	active := []docInput{}
	for _, d := range docs {
		if d.Enabled && len(trimJS(d.Content)) > 0 {
			active = append(active, d)
		}
	}
	name := bot.Name
	if name == "" {
		name = "Untitled bot"
	}
	parts := []string{
		fmt.Sprintf("# Bot: %s", name),
		fmt.Sprintf("Bot ID: %s", bot.ID),
	}
	if bot.Role != "" {
		parts = append(parts, fmt.Sprintf("Role: %s", bot.Role))
	}
	if (hostName != nil && *hostName != "") || (bot.HostID != nil && *bot.HostID != "") {
		hn := ""
		if hostName != nil && *hostName != "" {
			hn = *hostName
		} else {
			hn = *bot.HostID
		}
		parts = append(parts, fmt.Sprintf("Default machine: %s", hn))
	}
	parts = append(parts,
		"",
		"Follow the standing instructions below in every turn of this conversation unless a later explicit user request overrides them.",
		"",
		"## Identity (SOUL.md)",
		emptyOr(bot.Instructions, "(No SOUL instructions configured yet.)"),
	)
	if len(trimJS(bot.Memory)) > 0 {
		parts = append(parts, "", "## Memory (MEMORY.md)", excerpt(bot.Memory, memoryMaxChars))
	}
	var settingKeys []string
	if bot.Settings != nil {
		settingKeys = bot.Settings.Keys()
	}
	if len(settingKeys) > 0 {
		parts = append(parts, "", fmt.Sprintf("## Settings keys (%d)", len(settingKeys)), strings.Join(settingKeys, ", "))
	}
	if len(active) > 0 {
		parts = append(parts, "", "## Attached Markdown Documents")
		remaining := 12000
		for _, d := range active {
			if remaining <= 400 {
				parts = append(parts, fmt.Sprintf("- %s (%d chars; read via bot_read_state target=\"doc\", filename=\"%s\")", d.Filename, utf16Len(d.Content), d.Filename))
				continue
			}
			budget := 4000
			if remaining < budget {
				budget = remaining
			}
			chunk := excerpt(d.Content, budget)
			remaining -= utf16Len(chunk)
			parts = append(parts, fmt.Sprintf("### %s", d.Filename), chunk)
		}
	}
	if bot.CuaEnabled {
		sandbox := resolveSandboxName(bot.ID, bot.CuaSandboxMode, bot.CuaSandboxName)
		browser := ""
		if bot.CuaBrowser {
			browser = ", Chromium enabled"
		}
		var desc string
		if bot.CuaSandboxMode == "proto" {
			desc = fmt.Sprintf("This bot uses the shared CUA desktop sandbox \"%s\" on homelab (%s vCPU, %s MB RAM%s).", sandbox, jsNum(bot.CuaCPU), jsNum(bot.CuaMemoryMB), browser)
		} else {
			desc = fmt.Sprintf("This bot has a dedicated virtual desktop sandbox named \"%s\" (mode: %s, %s vCPU, %s MB RAM%s).", sandbox, bot.CuaSandboxMode, jsNum(bot.CuaCPU), jsNum(bot.CuaMemoryMB), browser)
		}
		parts = append(parts,
			"",
			"## Computer Use (CUA Desktop Sandbox on homelab)",
			desc,
			"Use the cua_* tools (cua_status, cua_ensure_sandbox, cua_exec, cua_screenshot, cua_mcp_call, cua_suspend) to control your desktop. Call cua_ensure_sandbox before interacting if it is not running yet, and cua_suspend when finishing long idle sessions to preserve homelab RAM headroom.",
			fmt.Sprintf("If running directly on homelab, ~/.local/bin/cua sb exec %s '<cmd>' and ~/.local/bin/cua sb mcp %s env tools also work directly.", sandbox, sandbox),
		)
	}
	return excerpt(strings.Join(parts, "\n"), maxAgentInstructions)
}

func emptyOr(s, def string) string {
	if s == "" {
		return def
	}
	return s
}
