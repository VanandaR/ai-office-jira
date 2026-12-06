# AI Office Jira

Aplikasi **Kantor Virtual Multi-Agent** (2D Visual Office + Real Repo Execution + Jira Integration):

- **Maya (Product Manager)**: Membaca struktur repo target, menyusun User Story & Acceptance Criteria, lalu membuat tiket Jira.
- **Raka (Software Engineer)**: Mengambil tiket Jira (`In Progress`), membaca & mengedit file nyata di repo target, menjalankan test, lalu memperbarui status ke `In Review`.
- **Sinta (QA Tester)**: Memeriksa perubahan kode, menjalankan test runner nyata (`npm test` atau custom command), mengirim laporan test ke komentar Jira, dan memindahkan tiket ke `Done` (atau mengembalikan ke Developer jika gagal).

## Menjalankan Aplikasi

```bash
npm install
npm run dev
```

Buka browser di `http://localhost:5173`.

## Konfigurasi

Buka tombol **Settings** di pojok kanan atas UI (atau salin `.env.example` menjadi `.env`):

1. **Target Repository Path**: Default mengarah ke `./sample-workspace` agar langsung bisa dicoba dengan aman.
2. **LLM Provider**:
   - `demo` — Mode simulasi cepat tanpa API key (tetap mengeksekusi edit & `npm test` nyata di `sample-workspace`).
   - `gemini` — Google Gemini API (`GEMINI_API_KEY`).
   - `openai` — OpenAI, OpenRouter, Groq, DeepSeek, atau endpoint OpenAI-compatible lainnya.
   - `ollama` — LLM lokal (`http://localhost:11434`).
3. **Jira Mode**:
   - `local` — Board Jira lokal tersimpan di `data/local-jira.json`.
   - `cloud` — Koneksi langsung ke Jira Cloud REST API v3 (Base URL, Email, API Token, Project Key).
