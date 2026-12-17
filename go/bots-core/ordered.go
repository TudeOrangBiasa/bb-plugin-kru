package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
)

// Ordered JSON object: preserves key insertion order like a JS object.
// Values are decoded with UseNumber semantics via decodeValue.

type Pair struct {
	K string
	V any
}

type OrderedObj struct {
	Pairs []Pair
}

func (o *OrderedObj) Get(k string) (any, bool) {
	for _, p := range o.Pairs {
		if p.K == k {
			return p.V, true
		}
	}
	return nil, false
}

func (o *OrderedObj) Set(k string, v any) {
	for i := range o.Pairs {
		if o.Pairs[i].K == k {
			o.Pairs[i].V = v
			return
		}
	}
	o.Pairs = append(o.Pairs, Pair{k, v})
}

func (o *OrderedObj) Keys() []string {
	ks := make([]string, len(o.Pairs))
	for i, p := range o.Pairs {
		ks[i] = p.K
	}
	return ks
}

func (o *OrderedObj) UnmarshalJSON(data []byte) error {
	v, err := decodeOrdered(data)
	if err != nil {
		return err
	}
	obj, ok := v.(*OrderedObj)
	if !ok {
		return fmt.Errorf("expected JSON object")
	}
	*o = *obj
	return nil
}

func (o OrderedObj) MarshalJSON() ([]byte, error) {
	var buf bytes.Buffer
	writeCompactValue(&buf, &o)
	return buf.Bytes(), nil
}

// decodeValue decodes one JSON value from dec (already positioned via Token
// stream) preserving object order and number tokens.
func decodeValue(dec *json.Decoder) (any, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	switch t := tok.(type) {
	case json.Delim:
		switch t {
		case '{':
			obj := &OrderedObj{}
			for dec.More() {
				kt, err := dec.Token()
				if err != nil {
					return nil, err
				}
				key, ok := kt.(string)
				if !ok {
					return nil, fmt.Errorf("object key is not a string")
				}
				v, err := decodeValue(dec)
				if err != nil {
					return nil, err
				}
				obj.Set(key, v)
			}
			if _, err := dec.Token(); err != nil {
				return nil, err
			}
			return obj, nil
		case '[':
			var arr []any
			for dec.More() {
				v, err := decodeValue(dec)
				if err != nil {
					return nil, err
				}
				arr = append(arr, v)
			}
			if _, err := dec.Token(); err != nil {
				return nil, err
			}
			if arr == nil {
				arr = []any{}
			}
			return arr, nil
		}
		return nil, fmt.Errorf("unexpected delimiter %q", string(t))
	default:
		return tok, nil
	}
}

func decodeOrdered(raw []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	return decodeValue(dec)
}

func decodeOrderedObj(raw []byte) (*OrderedObj, error) {
	v, err := decodeValue(newOrderedDecoder(raw))
	if err != nil {
		return nil, err
	}
	obj, ok := v.(*OrderedObj)
	if !ok {
		return nil, fmt.Errorf("expected JSON object")
	}
	return obj, nil
}

func newOrderedDecoder(raw []byte) *json.Decoder {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	return dec
}

func writeCompactValue(buf *bytes.Buffer, v any) {
	switch t := v.(type) {
	case *OrderedObj:
		buf.WriteByte('{')
		for i, p := range t.Pairs {
			if i > 0 {
				buf.WriteByte(',')
			}
			buf.Write(marshalJSONNoEscape(p.K))
			buf.WriteByte(':')
			writeCompactValue(buf, p.V)
		}
		buf.WriteByte('}')
	case []any:
		buf.WriteByte('[')
		for i, e := range t {
			if i > 0 {
				buf.WriteByte(',')
			}
			writeCompactValue(buf, e)
		}
		buf.WriteByte(']')
	case OrderedObj:
		writeCompactValue(buf, &t)
	default:
		buf.Write(marshalJSONNoEscape(t))
	}
}

// stringifyIndent mirrors JSON.stringify(v, null, 2).
func stringifyIndent(v any, level int) string {
	var buf bytes.Buffer
	writeIndentValue(&buf, v, 0)
	return buf.String()
}

func writeIndentValue(buf *bytes.Buffer, v any, level int) {
	inner := strings.Repeat("  ", level+1)
	outer := strings.Repeat("  ", level)
	switch t := v.(type) {
	case *OrderedObj:
		if len(t.Pairs) == 0 {
			buf.WriteString("{}")
			return
		}
		buf.WriteByte('{')
		for i, p := range t.Pairs {
			if i > 0 {
				buf.WriteByte(',')
			}
			buf.WriteByte('\n')
			buf.WriteString(inner)
			buf.Write(marshalJSONNoEscape(p.K))
			buf.WriteString(": ")
			writeIndentValue(buf, p.V, level+1)
		}
		buf.WriteByte('\n')
		buf.WriteString(outer)
		buf.WriteByte('}')
	case []any:
		if len(t) == 0 {
			buf.WriteString("[]")
			return
		}
		buf.WriteByte('[')
		for i, e := range t {
			if i > 0 {
				buf.WriteByte(',')
			}
			buf.WriteByte('\n')
			buf.WriteString(inner)
			writeIndentValue(buf, e, level+1)
		}
		buf.WriteByte('\n')
		buf.WriteString(outer)
		buf.WriteByte(']')
	default:
		buf.Write(marshalJSONNoEscape(t))
	}
}
