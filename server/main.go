package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// csrfGuard: untuk method mutasi, Origin/Referer (bila ada) HARUS same-origin.
// Tanpa keduanya: tolak (fetch modern selalu mengirim Origin pada POST).
func csrfGuard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		o := r.Header.Get("Origin")
		if o == "" {
			o = r.Header.Get("Referer")
		}
		if o == "" || !sameOriginURL(o, "http://"+r.Host) && !strings.HasPrefix(o, "http://"+r.Host+"/") && !strings.HasPrefix(o, "https://"+r.Host+"/") {
			// tidak ada origin, atau origin asing
			if o == "" {
				fail(w, 403, "Permintaan ditolak (CSRF).")
				return
			}
		}
		// verifikasi host origin == Host (abaikan scheme karena proxy TLS)
		ou, err := parseURL(o)
		if err != nil || !strings.EqualFold(ou.Host, r.Host) {
			fail(w, 403, "Permintaan ditolak (CSRF).")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func staticHandler() http.Handler {
	root := filepath.Join(cwd(), "out")
	fs := http.FileServer(http.Dir(root))
	index := filepath.Join(root, "index.html")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		// ponytail: Vite SPA — semua route non-API tanpa ekstensi disajikan index.html.
		// /api/* dan path berekstensi tetap 404 bila tidak ada, agar tidak menertelan error API/aset.
		if p == "/" || (!strings.HasPrefix(p, "/api/") && !strings.Contains(pathBase(p), ".")) {
			if _, err := os.Stat(index); err == nil {
				http.ServeFile(w, r, index)
				return
			}
		}
		fs.ServeHTTP(w, r)
	})
}

func pathBase(p string) string {
	if i := strings.LastIndex(p, "/"); i >= 0 {
		return p[i+1:]
	}
	return p
}

func main() {
	ctx := context.Background()
	loadDotEnv()
	sessionSecret() // fatal bila kosong/pendek — fail fast sebelum buka DB
	if err := openDB(ctx); err != nil {
		log.Fatalf("openDB: %v", err)
	}
	if err := initControlDB(ctx); err != nil {
		log.Fatalf("initControlDB: %v", err)
	}
	if err := seedDefaultTenant(ctx); err != nil {
		log.Fatalf("seedDefaultTenant: %v", err)
	}
	def, err := openTenantConn(ctx, "default")
	if err != nil {
		log.Fatalf("openTenantConn(default): %v", err)
	}
	ctx = ctxWithConn(ctx, def)
	reencryptLegacyRouterPasswords(ctx)

	mux := http.NewServeMux()
	// --- API GET ---
	mux.HandleFunc("GET /api/tenants", handleTenantsData)
	mux.HandleFunc("POST /api/tenants", handleTenantsPost)
	mux.HandleFunc("GET /api/saas/overview", handleSaasOverview)
	mux.HandleFunc("GET /api/infra/r2", handleR2Data)
	mux.HandleFunc("POST /api/infra/r2", handleR2Post)
	mux.HandleFunc("GET /api/me", handleMe)
	mux.HandleFunc("GET /api/public-settings", handlePublicSettings)
	mux.HandleFunc("GET /api/public/settings", handlePublicSettings)
	mux.HandleFunc("GET /api/dashboard", handleDashboard)
	mux.HandleFunc("GET /api/customers", handleCustomersList)
	mux.HandleFunc("GET /api/customers/detail", handleCustomerDetail)
	mux.HandleFunc("GET /api/register/data", handleRegisterData)
	mux.HandleFunc("GET /api/packages/data", handlePackagesData)
	mux.HandleFunc("GET /api/routers/data", handleRoutersData)
	mux.HandleFunc("GET /api/users/data", handleUsersData)
	mux.HandleFunc("GET /api/invoices/data", handleInvoicesData)
	mux.HandleFunc("GET /api/invoices/massdata", handleInvoicesMassData)
	mux.HandleFunc("GET /api/topologi/data", handleTopologiData)
	mux.HandleFunc("GET /api/unmanaged/data", handleUnmanagedData)
	mux.HandleFunc("GET /api/reminder/data", handleReminderData)
	mux.HandleFunc("GET /api/profile/data", handleProfileData)
	mux.HandleFunc("GET /api/cron/data", handleCronData)
	mux.HandleFunc("GET /api/wa/settings/data", handleWaSettingsData)
	mux.HandleFunc("GET /api/wa/connect/data", handleWaConnectData)
	mux.HandleFunc("GET /api/wa/templates/data", handleWaTemplatesData)
	mux.HandleFunc("GET /api/wa/logs/data", handleWaLogsData)
	mux.HandleFunc("GET /api/gowa_qr", handleGowaQr)
	mux.HandleFunc("GET /api/ppp_secrets", handlePppSecrets)
	mux.HandleFunc("GET /api/system", handleSystem)
	mux.HandleFunc("GET /api/auth/logout", handleLogout)
	// --- API POST ---
	mux.HandleFunc("POST /api/auth/login", handleLogin)
	mux.HandleFunc("POST /api/auth/logout", handleLogout)
	mux.HandleFunc("POST /api/profile/password", handleProfilePassword)
	mux.HandleFunc("POST /api/profile/appname", handleProfileAppname)
	mux.HandleFunc("POST /api/users", handleUsersPost)
	mux.HandleFunc("POST /api/packages", handlePackagesPost)
	mux.HandleFunc("POST /api/routers", handleRoutersPost)
	mux.HandleFunc("POST /api/mikrotik_test", handleMikrotikTest)
	mux.HandleFunc("POST /api/customers", handleCustomersPost)
	mux.HandleFunc("POST /api/customers/import", handleCustomersImport)
	mux.HandleFunc("POST /api/pay_invoice", handlePayInvoice)
	mux.HandleFunc("POST /api/inv_mass_generate", handleInvMassGenerate)
	mux.HandleFunc("POST /api/inv_mass_default_due", handleInvMassDefaultDue)
	mux.HandleFunc("POST /api/wa_settings", handleWaSettings)
	mux.HandleFunc("POST /api/wa_templates", handleWaTemplates)
	mux.HandleFunc("POST /api/wa_send_invoice", handleWaSendInvoice)
	mux.HandleFunc("POST /api/wa_send_reminder", handleWaSendReminder)
	mux.HandleFunc("POST /api/wa_queue_process", handleWaQueueProcess)
	mux.HandleFunc("POST /api/wa/logs/resend", handleWaLogResend)
	mux.HandleFunc("POST /api/remote_customer", handleRemoteCustomer)
	mux.HandleFunc("GET /api/remote_proxy/{id}/", handleRemoteProxy)
	mux.HandleFunc("POST /api/remote_proxy/{id}/", handleRemoteProxy)
	mux.HandleFunc("POST /api/remote_release", handleRemoteRelease)
	mux.HandleFunc("POST /api/cron", handleCron)
	mux.HandleFunc("POST /api/topologi", handleTopologi)
	// --- API DELETE ---
	mux.HandleFunc("DELETE /api/customers/{id}", func(w http.ResponseWriter, r *http.Request) { handleDelete(w, r, "customers") })
	mux.HandleFunc("DELETE /api/packages/{id}", func(w http.ResponseWriter, r *http.Request) { handleDelete(w, r, "packages") })
	mux.HandleFunc("DELETE /api/routers/{id}", func(w http.ResponseWriter, r *http.Request) { handleDelete(w, r, "routers") })
	mux.HandleFunc("GET /api/olts/data", handleOltsData)
	mux.HandleFunc("POST /api/olts", handleOltsPost)
	mux.HandleFunc("DELETE /api/olts/{id}", func(w http.ResponseWriter, r *http.Request) { handleDelete(w, r, "olts") })
	mux.HandleFunc("DELETE /api/users/{id}", func(w http.ResponseWriter, r *http.Request) { handleDelete(w, r, "users") })
	// ---_assets & static---
	mux.Handle("GET /assets/img/", assetsImgHandler())
	mux.Handle("/", staticHandler())

	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}
	startCronScheduler(ctx)
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           tenantMiddleware(csrfGuard(mux)),
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Printf("GoBill listening.prod on :%s (db pg=%v)", port, usePG)
	log.Fatal(srv.ListenAndServe())
}
