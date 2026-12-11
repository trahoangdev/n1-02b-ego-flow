# Infrastructure

Local: Vite + FastAPI or Docker Compose (Nginx frontend, backend). Supabase managed DB external, dataset bind-mount read-only. No postgres service, no automatic migration, ports loopback only. See README and docs/supabase.md. Public deployment blocked until auth/ACL, data license, secrets, TLS, backup and ingress security reviewed. Additional worker/queue only after measured bottleneck.
