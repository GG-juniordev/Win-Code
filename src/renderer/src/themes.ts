// Xcode editor themes.
import type * as monaco from 'monaco-editor';

interface Palette {
  bg: string; fg: string; line: string; selection: string; gutter: string;
  keyword: string; string: string; comment: string; number: string; attribute: string;
  type: string; projectType: string; call: string; projectCall: string; declaration: string; preprocessor: string; url: string;
  size?: number;
}
export interface Theme { id: string; name: string; dark: Palette; light: Palette }

// The Default Dark colours are fixed by SPEC.md section 2B.3.
const defaultDark: Palette = {
  bg: '1F1F24', fg: 'DFDFE0', line: '23252B', selection: '2E4D7B', gutter: '747478', keyword: 'FC5FA3', string: 'FC6A5D', comment: '6C7986', number: 'D0BF69', attribute: 'FC5FA3',
  type: '5DD8FF', projectType: '9EF1DD', call: '67B7A4', projectCall: '67B7A4', declaration: '41A1C0', preprocessor: 'FD8F3F', url: '5482FF',
};
const defaultLight: Palette = {
  bg: 'FFFFFF', fg: '262626', line: 'ECF5FF', selection: 'A4CDFF', gutter: 'A6A6A6', keyword: '9B2393', string: 'C41A16', comment: '5D6C79', number: '1C00CF', attribute: '9B2393',
  type: '3900A0', projectType: '1C464A', call: '6C36A9', projectCall: '326D74', declaration: '0F68A0', preprocessor: '643820', url: '0E0EFF',
};
const midnight: Palette = {
  bg: '000000', fg: 'FFFFFF', line: '1A1918', selection: '50524B', gutter: '6B6B6B', keyword: 'D31895', string: 'FF2C38', comment: '41CC45', number: '786DFF', attribute: 'D31895',
  type: '00A0FF', projectType: '23FF83', call: '00A0FF', projectCall: '23FF83', declaration: '41B8C5', preprocessor: 'E47C48', url: '4164FF',
};
const civic: Palette = {
  bg: '1F2029', fg: 'E1E2E7', line: '292B37', selection: '43455A', gutter: '6D7080', keyword: 'E12DA0', string: 'D3232E', comment: '45BB3E', number: '149C92', attribute: 'E12DA0',
  type: '25908D', projectType: '25A3B1', call: '25908D', projectCall: '25A3B1', declaration: '4FA6BC', preprocessor: 'C67C48', url: '4C7DE0',
};

export const THEMES: Theme[] = [
  { id: 'default', name: 'Default', dark: defaultDark, light: defaultLight },
  { id: 'midnight', name: 'Midnight', dark: midnight, light: midnight },
  { id: 'civic', name: 'Civic', dark: civic, light: civic },
  { id: 'presentation', name: 'Presentation', dark: { ...defaultDark, size: 18 }, light: { ...defaultLight, size: 18 } },
];
export const THEME_NAMES: [string, string][] = THEMES.map((t) => [t.id, t.name]);
export const palette = (id: string, dark: boolean) => { const t = THEMES.find((x) => x.id === id) ?? THEMES[0]; return dark ? t.dark : t.light; };

export function monacoTheme(p: Palette, dark: boolean): monaco.editor.IStandaloneThemeData {
  const rule = (token: string, foreground: string, fontStyle = '') => ({ token, foreground, fontStyle });
  const types = ['type', 'class', 'struct', 'enum', 'interface', 'typeParameter', 'actor', 'namespace'];
  const members = ['function', 'method', 'property', 'enumMember'];
  return {
    base: dark ? 'vs-dark' : 'vs', inherit: false,
    rules: [
      rule('', p.fg), rule('keyword', p.keyword, 'bold'), rule('modifier', p.keyword, 'bold'), rule('string', p.string), rule('regexp', p.string), rule('comment', p.comment), rule('number', p.number),
      rule('attribute', p.attribute), rule('macro', p.attribute), rule('decorator', p.attribute), rule('preprocessor', p.preprocessor), rule('url', p.url), rule('declaration', p.declaration), rule('variable', p.fg), rule('parameter', p.fg),
      ...types.flatMap((t) => [rule(t, p.projectType), rule(`${t}.defaultLibrary`, p.type), rule(`${t}.declaration`, p.type)]),
      ...members.flatMap((t) => [rule(t, p.projectCall), rule(`${t}.defaultLibrary`, p.call), rule(`${t}.declaration`, p.declaration)]),
      rule('keyword.json', p.keyword), rule('string.key.json', p.projectType), rule('string.value.json', p.string), rule('delimiter', p.fg), rule('tag', p.keyword), rule('attribute.name', p.type), rule('attribute.value', p.string),
    ],
    colors: {
      'editor.background': `#${p.bg}`, 'editor.foreground': `#${p.fg}`, 'editor.lineHighlightBackground': `#${p.line}`, 'editor.lineHighlightBorder': '#00000000', 'editor.selectionBackground': `#${p.selection}`, 'editor.inactiveSelectionBackground': `#${p.selection}90`,
      'editorLineNumber.foreground': `#${p.gutter}`, 'editorLineNumber.activeForeground': `#${p.fg}`, 'editorCursor.foreground': dark ? '#FFFFFF' : '#000000', 'editorGutter.background': `#${p.bg}`, 'editorIndentGuide.background1': '#00000000',
      'editorWidget.background': dark ? '#2C2C31' : '#F6F6F8', 'editorWidget.border': dark ? '#48484D' : '#D1D1D6', 'editorSuggestWidget.background': dark ? '#2C2C31' : '#F6F6F8', 'editorSuggestWidget.selectedBackground': '#0A84FF', 'editorSuggestWidget.selectedForeground': '#FFFFFF',
      'editorHoverWidget.background': dark ? '#2C2C31' : '#F6F6F8', 'minimap.background': `#${p.bg}`, 'scrollbar.shadow': '#00000000', 'scrollbarSlider.background': dark ? '#FFFFFF30' : '#00000030', 'scrollbarSlider.hoverBackground': dark ? '#FFFFFF50' : '#00000050',
      'editorOverviewRuler.border': '#00000000', 'editorError.foreground': '#FF453A', 'editorWarning.foreground': '#FFD60A', focusBorder: '#00000000',
      'input.background': dark ? '#1F1F24' : '#FFFFFF', 'list.hoverBackground': dark ? '#FFFFFF12' : '#0000000D',
    },
  };
}
