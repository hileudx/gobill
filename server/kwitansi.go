package main

import (
	"bytes"
	"context"
	_ "embed"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/math/fixed"
)

//go:embed fonts/DejaVuSans.ttf
var fontRegular []byte

//go:embed fonts/DejaVuSans-Bold.ttf
var fontBold []byte

var kata = []string{"", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"}

func terbilang(n float64) string {
	v := int64(n)
	if v < 0 {
		v = -v
	}
	if v < 12 {
		if int(v) < len(kata) {
			return kata[v]
		}
		return ""
	}
	if v < 20 {
		return strings.TrimSpace(terbilang(float64(v-10)) + " belas")
	}
	if v < 100 {
		r := terbilang(float64(v/10)) + " puluh"
		if v%10 != 0 {
			r += " " + terbilang(float64(v%10))
		}
		return r
	}
	if v < 200 {
		r := "seratus"
		if v%100 != 0 {
			r += " " + terbilang(float64(v%100))
		}
		return r
	}
	if v < 1000 {
		r := terbilang(float64(v/100)) + " ratus"
		if v%100 != 0 {
			r += " " + terbilang(float64(v%100))
		}
		return r
	}
	if v < 2000 {
		r := "seribu"
		if v%1000 != 0 {
			r += " " + terbilang(float64(v%1000))
		}
		return r
	}
	if v < 1000000 {
		r := terbilang(float64(v/1000)) + " ribu"
		if v%1000 != 0 {
			r += " " + terbilang(float64(v%1000))
		}
		return r
	}
	if v < 1000000000 {
		r := terbilang(float64(v/1000000)) + " juta"
		if v%1000000 != 0 {
			r += " " + terbilang(float64(v%1000000))
		}
		return r
	}
	r := terbilang(float64(v/1000000000)) + " milyar"
	if v%1000000000 != 0 {
		r += " " + terbilang(float64(v%1000000000))
	}
	return r
}
func wrapText(text string, maxChars int) []string {
	words := strings.Fields(text)
	if len(words) == 0 {
		return []string{"-"}
	}
	var lines []string
	cur := ""
	for _, w := range words {
		next := w
		if cur != "" {
			next = cur + " " + w
		}
		if len(next) > maxChars && cur != "" {
			lines = append(lines, cur)
			cur = w
		} else {
			cur = next
		}
	}
	if cur != "" {
		lines = append(lines, cur)
	}
	if len(lines) == 0 {
		return []string{"-"}
	}
	return lines
}
func mustFace(data []byte, size float64) font.Face {
	f, err := opentype.Parse(data)
	if err != nil {
		panic(err)
	}
	face, err := opentype.NewFace(f, &opentype.FaceOptions{Size: size, DPI: 72})
	if err != nil {
		panic(err)
	}
	return face
}
func drawText(img *image.RGBA, face font.Face, x, y int, col color.Color, s string) {
	d := &font.Drawer{Dst: img, Src: image.NewUniform(col), Face: face, Dot: fixed.Point26_6{X: fixed.I(x), Y: fixed.I(y)}}
	d.DrawString(s)
}
func drawRect(img *image.RGBA, x0, y0, x1, y1 int, col color.Color) {
	draw.Draw(img, image.Rect(x0, y0, x1, y1), image.NewUniform(col), image.Point{}, draw.Src)
}
func strokeRect(img *image.RGBA, x0, y0, x1, y1, w int, col color.Color) {
	drawRect(img, x0, y0, x1, y0+w, col)
	drawRect(img, x0, y1-w, x1, y1, col)
	drawRect(img, x0, y0, x0+w, y1, col)
	drawRect(img, x1-w, y0, x1, y1, col)
}

type KwitansiData struct {
	Nomor, TanggalLunas, Nama, Periode string
	Nominal                            float64
	Admin                              string
}

func renderKwitansiImage(ctx context.Context, data KwitansiData) (map[string]any, error) {
	// ponytail: URL publik tidak lagi wajib. File lokal di-upload langsung ke
	// gateway (waSendImage), jadi wa_public_base kosong tetap bisa kirim gambar.
	// Bila kelak gateway dipisah jauh dan upload file tidak memungkinkan, isi
	// wa_public_base dan jalur URL (image_url) akan dipakai lagi.
	publicBase := strings.TrimRight(strings.TrimSpace(getSetting(ctx, "wa_public_base", "")), "/")
	nomor := data.Nomor
	if nomor == "" {
		nomor = "x"
	}
	rows := []struct {
		label, val string
		bold       bool
	}{
		{"No. Kwitansi", nomor, true},
		{"Tanggal", data.TanggalLunas, false},
		{"Diterima dari", data.Nama, true},
		{"Periode", data.Periode, false},
		{"Jumlah", rupiah(data.Nominal), true},
		{"Terbilang", strings.TrimSpace(terbilang(data.Nominal) + " rupiah"), false},
		{"Petugas", data.Admin, false},
	}
	type er struct {
		label, val string
		bold       bool
	}
	var expanded []er
	for _, r := range rows {
		for i, l := range wrapText(r.val, 54) {
			lab := ""
			if i == 0 {
				lab = r.label
			}
			expanded = append(expanded, er{lab, l, r.bold})
		}
	}
	W := 800
	headerH := 140
	rowH := 34
	H := headerH + 70 + len(expanded)*rowH + 170
	img := image.NewRGBA(image.Rect(0, 0, W, H))
	drawRect(img, 0, 0, W, H, color.White)
	drawRect(img, 0, 0, W, 90, color.Black)
	faceBold22 := mustFace(fontBold, 22)
	face15 := mustFace(fontRegular, 15)
	faceBold15 := mustFace(fontBold, 15)
	faceBold30 := mustFace(fontBold, 30)
	drawText(img, faceBold22, (W-360)/2, 135, color.Black, "KWITANSI PEMBAYARAN")
	// judul di tengah perkiraan (lebar ukur sederhana: pakai x tetap bila teks lebih pendek) — sesuaikan dengan approx width
	// Hitung lebar teks:
	// (drawText ulang tidak perlu; posisi TS fixed. Pertahankan.)
	y := headerH + 60
	grey := color.RGBA{0x5a, 0x5a, 0x5a, 255}
	black := color.Black
	for _, r := range expanded {
		if r.label != "" {
			drawText(img, face15, 40, y, grey, r.label)
		}
		f := face15
		if r.bold {
			f = faceBold15
		}
		drawText(img, f, 230, y, black, r.val)
		y += rowH
	}
	drawText(img, face15, 60, y+30, black, "Penerima,")
	drawText(img, face15, 60, y+110, black, "("+data.Admin+")")
	// stempel LUNAS merah (tanpa rotasi presisi; kotak merah)
	red := color.RGBA{0xc8, 0x1e, 0x1e, 255}
	sx, sy := W-270, y-10
	strokeRect(img, sx, sy, sx+220, sy+80, 3, red)
	strokeRect(img, sx+4, sy+4, sx+216, sy+76, 2, red)
	// perkiraan tengah: "LUNAS" ~110px @30 bold
	drawText(img, faceBold30, sx+55, sy+55, red, "LUNAS")
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	pngBytes := buf.Bytes()
	file := "kwitansi-" + sanitizeFile(nomor) + ".png"
	// Selalu tulis file lokal: waSendImage upload byte file ke GOWA lewat multipart
	// (tidak bergantung R2_PUBLIC_URL / bucket publik). R2 hanya salinan tambahan.
	dir := filepath.Join(cwd(), "data", "uploads")
	os.MkdirAll(dir, 0755)
	full := filepath.Join(dir, file)
	if err := os.WriteFile(full, pngBytes, 0644); err != nil {
		return nil, err
	}
	ref := map[string]any{"ok": true, "file": file, "path": full}
	if useR2() {
		key := "kwitansi/" + file
		if _, err := putFileR2(key, pngBytes, "image/png"); err == nil {
			if pub := r2PublicUrl(key); pub != "" {
				ref["url"] = pub
			}
		}
	}
	if _, ok := ref["url"]; !ok && publicBase != "" {
		ref["url"] = publicBase + "/assets/img/" + file + "?v=" + fmt.Sprint(time.Now().UnixMilli())
	}
	return ref, nil
}
func sanitizeFile(s string) string {
	var b strings.Builder
	for _, r := range s {
		if (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' {
			b.WriteRune(r)
		} else {
			b.WriteRune('-')
		}
	}
	r := b.String() // collapse -- seperti regex [^..]+
	for strings.Contains(r, "--") {
		r = strings.ReplaceAll(r, "--", "-")
	}
	return r
}
