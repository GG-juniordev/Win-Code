import * as babel from 'prettier/plugins/babel';
import * as estree from 'prettier/plugins/estree';
import * as html from 'prettier/plugins/html';
import * as markdown from 'prettier/plugins/markdown';
import * as postcss from 'prettier/plugins/postcss';
import * as typescript from 'prettier/plugins/typescript';
import * as yaml from 'prettier/plugins/yaml';
import { format } from 'prettier/standalone';

const plugins = [babel, estree, html, markdown, postcss, typescript, yaml] as never[];

self.onmessage = async (e: MessageEvent<{ id: number; text: string; parser: string; options: Record<string, unknown> }>) => {
  const { id, text, parser, options } = e.data;
  try {
    self.postMessage({ id, text: await format(text, { ...options, parser, plugins }) });
  } catch (err) {
    // Prettier adds a code frame; the first line says what is wrong and where.
    self.postMessage({ id, error: (err instanceof Error ? err.message : String(err)).split('\n')[0] });
  }
};
