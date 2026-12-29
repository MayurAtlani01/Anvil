/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ANVIL_WEBSITE_URL?: string;
}

declare module '*.css?inline' {
  const content: string;
  export default content;
}
