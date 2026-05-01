# UniMatch

UniMatch is a full-stack Ontario university program recommender based on the UniSelect Ontario PRD.

## Stack

- React + Vite frontend
- Express TypeScript API
- PostgreSQL database with `programs` and `prerequisites`

## Local Setup

1. Install dependencies:

```bash
npm install
```

2. Start PostgreSQL:

```bash
docker compose up -d
```

3. Configure environment:

```bash
cp .env.example .env
```

4. Create schema and seed the OUInfo program catalog:

```bash
npm run db:setup
```

5. Run the app:

```bash
npm run dev
```

The frontend runs on `http://localhost:5173`; the API runs on `http://localhost:3001`.

## Recommendation API

`POST /api/recommendations`

```json
{
  "courses": [
    { "name": "ENG4U", "grade": 88 },
    { "name": "MHF4U", "grade": 91 }
  ],
  "interests": ["engineering", "co-op"],
  "average": 89
}
```

The API filters out programs where required prerequisites are missing or the student's average is below the program's lower grade range, compares the student's average to the program's typical average, and returns a ranked list with `reach`, `match`, or `safety` classifications.

## Data Strategy

The app does not scrape university websites during a recommendation request. Recommendations need to be fast and repeatable, so the request path reads structured program data from PostgreSQL. If PostgreSQL is not available yet, the API falls back to the bundled OUInfo catalog in `src/server/programCatalog.generated.ts`.

Refresh the bundled OUInfo snapshot with:

```bash
npm run import:ouinfo
```

The right long-term ingestion flow is:

1. Collect official program pages, OUAC data, and registrar pages into a staging table.
2. Normalize prerequisites, average bands, tuition, co-op, city, and program metadata.
3. Review changes before publishing them into the `programs` and `prerequisites` tables.
4. Store `last_verified` so stale data can be shown or flagged in the UI.
