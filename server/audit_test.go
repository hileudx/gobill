package main

import "testing"

func TestTerbilang(t *testing.T) {
	cases := map[float64]string{
		0: "", 1: "satu", 10: "sepuluh", 11: "sebelas", 12: "dua belas",
		19: "sembilan belas", 20: "dua puluh", 21: "dua puluh satu",
		100: "seratus", 111: "seratus sebelas", 1000: "seribu",
		11000: "sebelas ribu", 150000: "seratus lima puluh ribu",
		1000000: "satu juta", 1234567: "satu juta dua ratus tiga puluh empat ribu lima ratus enam puluh tujuh",
	}
	for n, want := range cases {
		if got := terbilang(n); got != want {
			t.Errorf("terbilang(%v)=%q want %q", n, got, want)
		}
	}
}

func TestNumberedSkipsLiteral(t *testing.T) {
	s, vals := numbered("SELECT 'a?b' AS x, ? AS y, 'it''s ?' AS z, ?", []any{1, 2})
	want := "SELECT 'a?b' AS x, $1 AS y, 'it''s ?' AS z, $2"
	if s != want {
		t.Errorf("got %q want %q", s, want)
	}
	if len(vals) != 2 || vals[0] != 1 || vals[1] != 2 {
		t.Errorf("vals=%v", vals)
	}
}

func TestSameOriginURL(t *testing.T) {
	ok := [][2]string{{"http://127.0.0.1:3000/q/a.png", "http://127.0.0.1:3000"}}
	bad := [][2]string{
		{"http://127.0.0.1:3000.evil.com/a.png", "http://127.0.0.1:3000"},
		{"https://127.0.0.1:3000/a.png", "http://127.0.0.1:3000"},
		{"/relative.png", "http://127.0.0.1:3000"},
		{"", "http://x"},
	}
	for _, p := range ok {
		if !sameOriginURL(p[0], p[1]) {
			t.Errorf("should allow %q vs %q", p[0], p[1])
		}
	}
	for _, p := range bad {
		if sameOriginURL(p[0], p[1]) {
			t.Errorf("should reject %q vs %q", p[0], p[1])
		}
	}
}
