import type { AstroIntegration } from 'astro';
import type { ConfigCompleta, ConfigPainel } from './config';

export default function painel(config: ConfigPainel | ConfigCompleta): AstroIntegration;
export type { ConfigPainel, ConfigCompleta } from './config';
