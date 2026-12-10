import { defineConfig, sessionDrivers } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

export default defineConfig({
  output: "server",
  adapter: cloudflare({
    imageService: "passthrough"
  }),
  session: {
    driver: sessionDrivers.lruCache({ max: 50 })
  },
  build: {
    format: "directory"
  }
});