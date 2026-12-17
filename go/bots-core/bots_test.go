package main

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

type fixture struct {
	Name     string          `json:"name"`
	Cmd      string          `json:"cmd"`
	Input    json.RawMessage `json:"input"`
	Expected json.RawMessage `json:"expected"`
}

// canonical decodes with UseNumber and re-marshals (map keys sorted) so
// comparisons are semantic for objects but exact for strings inside.
func canonical(raw []byte) (string, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return "", err
	}
	// encoding/json marshals maps with sorted keys and preserves
	// json.Number tokens, so this canonicalizes object key order.
	out, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	return string(out), nil
}

func TestParityFixtures(t *testing.T) {
	data, err := os.ReadFile("testdata/fixtures.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixtures []fixture
	if err := json.Unmarshal(data, &fixtures); err != nil {
		t.Fatal(err)
	}
	if len(fixtures) < 200 {
		t.Fatalf("only %d fixtures, want >=200", len(fixtures))
	}
	failures := 0
	for _, f := range fixtures {
		out, code := run(f.Cmd, f.Input)
		var expObj struct {
			Error string `json:"__error__"`
		}
		isErr := json.Unmarshal(f.Expected, &expObj) == nil && expObj.Error != ""
		if isErr {
			var got struct {
				Error string `json:"error"`
			}
			_ = json.Unmarshal(out, &got)
			if code != 1 || got.Error != expObj.Error {
				t.Errorf("%s (%s): want error %q, got code=%d out=%s", f.Name, f.Cmd, expObj.Error, code, out)
				failures++
			}
			continue
		}
		if code != 0 {
			t.Errorf("%s (%s): want success, got code=%d out=%s", f.Name, f.Cmd, code, out)
			failures++
			continue
		}
		gotC, err1 := canonical(out)
		wantC, err2 := canonical(f.Expected)
		if err1 != nil || err2 != nil {
			t.Errorf("%s: canonicalize err %v %v", f.Name, err1, err2)
			failures++
			continue
		}
		if gotC != wantC {
			t.Errorf("%s (%s):\n got %s\nwant %s", f.Name, f.Cmd, truncate(gotC, 400), truncate(wantC, 400))
			failures++
		}
	}
	if failures > 0 {
		t.Fatalf("%d parity failures", failures)
	}
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n] + "..."
	}
	return s
}

func TestUnknownCommand(t *testing.T) {
	_, code := run("nope", []byte("{}"))
	if code != 2 {
		t.Fatalf("code=%d want 2", code)
	}
}

func TestBinaryShapeViaRun(t *testing.T) {
	// Spot-check the exact stdout contract for one routing case.
	out, code := run("parse-route", []byte(`{"subPath":"bot_1/thr_9"}`))
	if code != 0 || string(out) != `{"view":"chat","botId":"bot_1","threadId":"thr_9"}` {
		t.Fatalf("got code=%d out=%s", code, out)
	}
}
