import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const config = [
  {
    ignores: [".next/**", "node_modules/**", ".tmp/**", "coverage/**", "next-env.d.ts", "supabase/functions/**"],
  },
  ...nextCoreWebVitals,
];

export default config;
