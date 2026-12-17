package main

import "encoding/json"

// Mirrors lib/appearance.ts constants (lists only; labels stay in UI).

var avatarShapes = map[string]bool{
	"round": true, "flower": true, "star": true, "cloud": true, "heart": true,
	"shield": true, "hexagon": true, "sun": true, "triangle": true,
	"question": true, "exclaim": true, "plus": true, "hash": true,
}

var avatarExpressions = map[string]bool{
	"curious": true, "happy": true, "focused": true, "sleepy": true,
	"neutral": true, "surprised": true, "excited": true, "laughing": true,
	"angry": true, "sad": true, "scared": true, "suspicious": true,
	"confused": true, "proud": true, "shy": true, "unimpressed": true,
}

var avatarMotions = map[string]bool{"calm": true, "playful": true, "still": true}

type BlobAvatar struct {
	Version    int     `json:"version"`
	Type       string  `json:"type"`
	Shape      string  `json:"shape"`
	Color      string  `json:"color"`
	Expression *string `json:"expression,omitempty"`
	Motion     *string `json:"motion,omitempty"`
}

func isHexColor(s string) bool {
	if len(s) != 7 || s[0] != '#' {
		return false
	}
	for _, c := range s[1:] {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
			return false
		}
	}
	return true
}

// parseAvatar mirrors bots.ts parseAvatar (bots.ts:88).
func parseAvatar(value *string) *BlobAvatar {
	if value == nil || *value == "" {
		return nil
	}
	v, err := decodeOrdered([]byte(*value))
	if err != nil {
		return nil
	}
	obj, ok := v.(*OrderedObj)
	if !ok {
		return nil
	}
	allowed := map[string]bool{"version": true, "type": true, "shape": true, "color": true, "expression": true, "motion": true}
	for _, k := range obj.Keys() {
		if !allowed[k] {
			return nil
		}
	}
	ver, ok := obj.Get("version")
	if !ok {
		return nil
	}
	vn, ok := ver.(json.Number)
	if !ok {
		return nil
	}
	if fv, err := vn.Float64(); err != nil || fv != 1 {
		return nil
	}
	typ, ok := obj.Get("type")
	if !ok || typ != "blob" {
		return nil
	}
	shapeV, ok := obj.Get("shape")
	shape, _ := shapeV.(string)
	if !ok || !avatarShapes[shape] {
		return nil
	}
	colorV, ok := obj.Get("color")
	color, _ := colorV.(string)
	if !ok || !isHexColor(color) {
		return nil
	}
	av := &BlobAvatar{Version: 1, Type: "blob", Shape: shape, Color: color}
	if ev, present := obj.Get("expression"); present {
		es, ok := ev.(string)
		if !ok || !avatarExpressions[es] {
			return nil
		}
		av.Expression = &es
	}
	if mv, present := obj.Get("motion"); present {
		ms, ok := mv.(string)
		if !ok || !avatarMotions[ms] {
			return nil
		}
		av.Motion = &ms
	}
	return av
}
