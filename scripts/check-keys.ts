
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '../.env') });

console.log('OPENAI_API_KEY:', process.env.OPENAI_API_KEY ? 'Set (HIDDEN)' : 'NOT SET');
console.log('VOYAGE_API_KEY:', process.env.VOYAGE_API_KEY ? 'Set (HIDDEN)' : 'NOT SET');
console.log('ANTHROPIC_API_KEY:', process.env.ANTHROPIC_API_KEY ? 'Set (HIDDEN)' : 'NOT SET');
console.log('KIMI_API_KEY:', process.env.KIMI_API_KEY ? 'Set (HIDDEN)' : 'NOT SET');
console.log('PINECONE_INDEX:', process.env.PINECONE_INDEX || 'cisoai-security-knowledge');
