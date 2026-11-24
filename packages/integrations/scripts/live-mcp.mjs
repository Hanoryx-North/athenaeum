// Resolve the TypeScript loader from this checkout regardless of the client's working directory.
import { register } from 'tsx/esm/api';

register();
await import('../src/mcp/bin.ts');
