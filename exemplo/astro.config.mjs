// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import painel from 'painel-astro';
import config from './painel.config.ts';

export default defineConfig({
  output: 'static',
  adapter: cloudflare(),
  integrations: [painel(config)],
  i18n: { locales: ['pt', 'en'], defaultLocale: 'pt', routing: { prefixDefaultLocale: false } },
});
