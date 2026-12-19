package main

import (
	"embed"
	"io/fs"
)

// Frontend hasil build Vite di server/webdist di-embed ke binary Go.
// .gitkeep menjaga direktori tetap ada agar package tetap bisa dikompilasi
// pada checkout baru sebelum `npm run build` dijalankan.
//
//go:embed all:webdist
var webAssets embed.FS

func embeddedWebFS() fs.FS {
	sub, err := fs.Sub(webAssets, "webdist")
	if err != nil {
		return nil
	}
	return sub
}
