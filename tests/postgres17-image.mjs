// Supabase Postgres 17.6.1.136. CI pulls the production digest from
// Supabase's public ECR mirror to avoid shared Docker Hub pull limits.
// Keep the exact existing image requirement for disposable local clusters.
export const expectedPostgresImage =
  process.env.GITHUB_ACTIONS === "true"
    ? "public.ecr.aws/supabase/postgres@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00"
    : "supabase/postgres:17.6.1.136";
