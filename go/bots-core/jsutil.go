package main

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
)

// JS string semantics helpers. JS strings are UTF-16; .length and slice()
// count UTF-16 code units, trim() removes WhiteSpace + LineTerminator
// (including U+FEFF), and \s in regexes matches JS whitespace.

func isJSSpace(r rune) bool {
	return r == '\uFEFF' || unicode.IsSpace(r)
}

func trimJS(s string) string {
	return strings.TrimFunc(s, isJSSpace)
}

func utf16Len(s string) int {
	return len(utf16.Encode([]rune(s)))
}

func utf16Units(s string) []uint16 {
	return utf16.Encode([]rune(s))
}

// utf16Slice mirrors JS String.prototype.slice(0, n) over UTF-16 units.
// A boundary inside a surrogate pair yields U+FFFD in Go where JS would
// keep a lone surrogate; that input is not representable in Go strings.
func utf16Slice(s string, n int) string {
	u := utf16Units(s)
	if len(u) <= n {
		return s
	}
	return string(utf16.Decode(u[:n]))
}

func collapseWS(s string) string {
	var b strings.Builder
	inSpace := false
	started := false
	for _, r := range s {
		if isJSSpace(r) {
			if started {
				inSpace = true
			}
			continue
		}
		if inSpace {
			b.WriteByte(' ')
			inSpace = false
		}
		b.WriteRune(r)
		started = true
	}
	return b.String()
}

func jsNum(f float64) string {
	if f == float64(int64(f)) && f < 9e15 && f > -9e15 {
		return strconv.FormatInt(int64(f), 10)
	}
	return formatFloat(f)
}

// marshalJSONNoEscape marshals with HTML escaping off, like JSON.stringify
// for the characters our outputs contain.
func marshalJSONNoEscape(v any) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
	return bytes.TrimRight(buf.Bytes(), "\n")
}

func formatFloat(f float64) string {
	b, _ := json.Marshal(f)
	return string(b)
}
