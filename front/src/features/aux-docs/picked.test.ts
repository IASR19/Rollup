import { describe, expect, it } from 'vitest';

import { folderPaths, fromFileList, isJunk } from './picked';

function fileAt(path: string) {
  const name = path.split('/').pop()!;
  const file = new File(['x'], name);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

describe('picked files and folders', () => {
  it('keeps the folders each file sits in and drops system leftovers', () => {
    const picked = fromFileList([
      fileAt('Projeto/Templates/modelo.docx'),
      fileAt('Projeto/Templates/Thumbs.db'),
      fileAt('Projeto/~$modelo.docx'),
      fileAt('Projeto/leia.pdf'),
    ]);
    expect(picked.files.map((f) => [f.file.name, f.dirs])).toEqual([
      ['modelo.docx', ['Projeto', 'Templates']],
      ['leia.pdf', ['Projeto']],
    ]);
  });

  it('a loose file goes right where it is dropped', () => {
    expect(fromFileList([new File(['x'], 'a.pdf')]).files[0].dirs).toEqual([]);
  });

  it('lists each folder once, parents first, empty ones included', () => {
    const paths = folderPaths({
      files: [
        { file: new File(['x'], 'a'), dirs: ['A', 'B'] },
        { file: new File(['x'], 'b'), dirs: ['a', 'b'] },
      ],
      dirs: [['A', 'Vazia']],
    });
    expect(paths).toEqual([['A'], ['A', 'Vazia'], ['A', 'B']]);
  });

  it('knows what not to send', () => {
    expect(isJunk('.DS_Store')).toBe(true);
    expect(isJunk('desktop.ini')).toBe(true);
    expect(isJunk('relatório.pdf')).toBe(false);
  });
});
