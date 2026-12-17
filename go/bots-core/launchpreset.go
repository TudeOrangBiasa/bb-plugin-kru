package main

// Mirrors lib/launch-preset.ts (zod strict schema validated by hand).

const maxInitialPromptChars = 8192

type LaunchExecution struct {
	ProviderID     string  `json:"providerId"`
	Model          string  `json:"model"`
	ReasoningLevel string  `json:"reasoningLevel"`
	ServiceTier    *string `json:"serviceTier,omitempty"`
	PermissionMode *string `json:"permissionMode"`
}

type LaunchPreset struct {
	Execution     *LaunchExecution `json:"execution"`
	Workspace     string           `json:"workspace"`
	InitialPrompt string           `json:"initialPrompt"`
}

func emptyLaunchPreset() *LaunchPreset {
	return &LaunchPreset{Execution: nil, Workspace: "checkout", InitialPrompt: ""}
}

func strictKeys(obj *OrderedObj, allowed map[string]bool) bool {
	for _, k := range obj.Keys() {
		if !allowed[k] {
			return false
		}
	}
	return true
}

func reqString(obj *OrderedObj, key string) (string, bool) {
	v, ok := obj.Get(key)
	if !ok {
		return "", false
	}
	s, ok := v.(string)
	return s, ok
}

// parseLaunchPreset mirrors lib/launch-preset.ts parseLaunchPreset: any
// schema failure (including unknown keys, zod .strict()) yields nil.
// zod .trim() on providerId/model transforms the stored value.
func parseLaunchPreset(raw *string) *LaunchPreset {
	if raw == nil || *raw == "" {
		return nil
	}
	v, err := decodeOrdered([]byte(*raw))
	if err != nil {
		return nil
	}
	top, ok := v.(*OrderedObj)
	if !ok {
		return nil
	}
	if !strictKeys(top, map[string]bool{"execution": true, "workspace": true, "initialPrompt": true}) {
		return nil
	}
	execV, hasExec := top.Get("execution")
	ws, okWs := reqString(top, "workspace")
	ip, okIP := reqString(top, "initialPrompt")
	if !hasExec || !okWs || !okIP {
		return nil
	}
	if ws != "checkout" && ws != "worktree" {
		return nil
	}
	if utf16Len(ip) > maxInitialPromptChars {
		return nil
	}
	preset := &LaunchPreset{Workspace: ws, InitialPrompt: ip}
	if execV == nil {
		return preset
	}
	exec, ok := execV.(*OrderedObj)
	if !ok {
		return nil
	}
	if !strictKeys(exec, map[string]bool{"providerId": true, "model": true, "reasoningLevel": true, "serviceTier": true, "permissionMode": true}) {
		return nil
	}
	pid, ok1 := reqString(exec, "providerId")
	model, ok2 := reqString(exec, "model")
	reason, ok3 := reqString(exec, "reasoningLevel")
	pmV, hasPM := exec.Get("permissionMode")
	if !ok1 || !ok2 || !ok3 || !hasPM {
		return nil
	}
	pid = trimJS(pid)
	model = trimJS(model)
	if len(pid) == 0 || len(model) == 0 || len(reason) == 0 {
		return nil
	}
	le := &LaunchExecution{ProviderID: pid, Model: model, ReasoningLevel: reason}
	if stV, present := exec.Get("serviceTier"); present {
		st, ok := stV.(string)
		if !ok || len(st) == 0 {
			return nil
		}
		le.ServiceTier = &st
	}
	if pmV == nil {
		le.PermissionMode = nil
	} else {
		pm, ok := pmV.(string)
		if !ok || (pm != "accept-edits" && pm != "auto" && pm != "full") {
			return nil
		}
		le.PermissionMode = &pm
	}
	preset.Execution = le
	return preset
}

// buildBotDefaultEnvironment mirrors lib/launch-preset.ts.
// Returns nil for the JS `undefined` (no hostId) case. Ordered objects keep
// the exact key sets (e.g. unmanaged workspace carries "path":null).
func buildBotDefaultEnvironment(hostID, projectID *string, workspace *string) *OrderedObj {
	if hostID == nil || *hostID == "" {
		return nil
	}
	env := &OrderedObj{}
	env.Set("type", "host")
	env.Set("hostId", *hostID)
	ws := &OrderedObj{}
	if projectID == nil || *projectID == "" {
		ws.Set("type", "personal")
	} else if workspace != nil && *workspace == "worktree" {
		ws.Set("type", "managed-worktree")
		bb := &OrderedObj{}
		bb.Set("kind", "default")
		ws.Set("baseBranch", bb)
	} else {
		ws.Set("type", "unmanaged")
		ws.Set("path", nil)
	}
	env.Set("workspace", ws)
	return env
}

// launchComposerSeeds mirrors lib/launch-preset.ts launchComposerSeeds.
// Empty strings fall through via JS `||` semantics.
func launchComposerSeeds(providerID, model string, reasoningLevel *string, preset *LaunchPreset) *OrderedObj {
	var exec *LaunchExecution
	var prompt string
	if preset != nil {
		exec = preset.Execution
		prompt = preset.InitialPrompt
	}
	pid := providerID
	if exec != nil && exec.ProviderID != "" {
		pid = exec.ProviderID
	}
	md := model
	if exec != nil && exec.Model != "" {
		md = exec.Model
	}
	var rl string
	if exec != nil && exec.ReasoningLevel != "" {
		rl = exec.ReasoningLevel
	} else if reasoningLevel != nil {
		rl = *reasoningLevel
	}
	out := &OrderedObj{}
	if prompt != "" {
		out.Set("initialPrompt", prompt)
	}
	if pid != "" {
		out.Set("defaultProviderId", pid)
	}
	if md != "" {
		out.Set("defaultModel", md)
	}
	if rl != "" {
		out.Set("defaultReasoningLevel", rl)
	}
	if exec != nil && exec.ServiceTier != nil && *exec.ServiceTier != "" {
		out.Set("defaultServiceTier", *exec.ServiceTier)
	}
	if exec != nil && exec.PermissionMode != nil && *exec.PermissionMode != "" {
		out.Set("defaultPermissionMode", *exec.PermissionMode)
	}
	return out
}
