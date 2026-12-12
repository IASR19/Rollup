import {
  buildEml,
  DEFAULT_TEMPLATE,
  EMAIL_COLUMNS,
  emlFileName,
  renderBody,
  renderSubject,
  SignalRow,
  SignalVars,
  workTypeFrom,
} from './email-signal.rules';

const row = (over: Partial<SignalRow> = {}): SignalRow => ({
  siteCode: 'CEIIP',
  clientCode: 'CE588624',
  siteName: 'INDEPENDÊNCIA - PALESTINA',
  city: 'Independência',
  uf: 'CE',
  target: '2027-01',
  document: 'Pré-Solução',
  scope: 'Swap',
  workType: 'Lógico',
  deadline: '2027-01-15',
  priceCents: 24000,
  ...over,
});

const vars = (rows: SignalRow[]): SignalVars => ({
  projeto: 'Vivo Sirius',
  codinome: 'Projeto Aurora',
  executor: 'Diego',
  rows,
  prices: [
    { document: 'Pré-Solução', priceCents: 24000 },
    { document: 'PPI', priceCents: 24000 },
    { document: 'BOQ', priceCents: 20000 },
    { document: 'PDI', priceCents: 3000 },
  ],
});

/** Decodes every base64 body part of an .eml (the parts are separated by the boundary). */
const decodedParts = (eml: string) =>
  [...eml.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)].map((m) =>
    Buffer.from(m[1].replace(/\r\n/g, ''), 'base64').toString('utf8'),
  );

describe('email-signal rules', () => {
  it('has the ten columns in the agreed order and a default template using all of them', () => {
    expect(EMAIL_COLUMNS.map((c) => c.title)).toEqual([
      'Sigla',
      'Código do cliente',
      'Site',
      'Cidade/UF',
      'Meta',
      'Documento',
      'Escopo',
      'Tipo de obra',
      'Deadline',
      'Valor',
    ]);
    expect(DEFAULT_TEMPLATE.columns).toEqual(EMAIL_COLUMNS.map((c) => c.key));
    expect(DEFAULT_TEMPLATE.subject).toBe('[{projeto}] Demanda de {documento} - Site {site}');
  });

  it('fills the subject: client code for one site, a count for several, distinct documents', () => {
    expect(renderSubject(DEFAULT_TEMPLATE.subject, vars([row()]))).toBe(
      '[Vivo Sirius] Demanda de Pré-Solução - Site CE588624',
    );
    expect(renderSubject('{site}', vars([row({ clientCode: null })]))).toBe('CEIIP');
    const three = [
      row(),
      row({ siteCode: 'CEXXB', document: 'TSSR' }),
      row({ siteCode: 'CEYYY', document: 'PPI' }),
    ];
    expect(renderSubject('{documento} - {site} ({quantidade})', vars(three))).toBe(
      'Pré-Solução, TSSR e PPI - 3 sites (3)',
    );
    // Same site, two documents: still one site.
    expect(renderSubject('{site}', vars([row(), row({ document: 'TSSR' })]))).toBe('CE588624');
    expect(renderSubject('{codinome} {executor} {sigla} {nada}', vars([row()]))).toBe(
      'Projeto Aurora Diego CEIIP {nada}',
    );
  });

  it('puts the table where {tabela} is, in the chosen column order, with dashes for blanks', () => {
    const { html, text } = renderBody(
      'Olá, {executor}.\n{tabela}',
      vars([row(), row({ siteCode: 'CEXXB', target: null, deadline: null, workType: null })]),
      ['SIGLA', 'CITY_UF', 'TARGET', 'DEADLINE', 'WORK_TYPE'],
    );
    expect(html).toContain('Olá, Diego.<br>');
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    expect(headers).toEqual(['Sigla', 'Cidade/UF', 'Meta', 'Deadline', 'Tipo de obra']);
    expect(html).toContain('>Independência/CE<');
    expect(html).toContain('>jan/2027<');
    expect(html).toContain('>15/01/2027<');
    expect(html.match(/>—</g)).toHaveLength(3);
    expect(text).toContain('Sigla | Cidade/UF | Meta | Deadline | Tipo de obra');
    expect(text).toContain('CEIIP | Independência/CE | jan/2027 | 15/01/2027 | Lógico');
  });

  it("tells the executor what each document pays and the demand's total", () => {
    const rows = [row(), row({ siteCode: 'CEXXB', document: 'PDI', priceCents: 3000 })];
    const { html, text } = renderBody('{tabela}\n{valores}\nTotal: {valor}', vars(rows), [
      'SIGLA',
      'VALUE',
    ]);
    expect(html).toContain('>R$\u00a0240,00<');
    expect(html).toContain('>R$\u00a030,00<');
    expect(html).toContain('Total: <strong>R$ 270,00</strong>');
    // The agreed values: every document of the project, in pipeline order.
    const tables = html.split('<table').length - 1;
    expect(tables).toBe(2);
    expect(text).toContain('Documento | Valor');
    expect(text).toContain('BOQ | R$\u00a0200,00');
    expect(renderSubject('{valor}', vars([row({ priceCents: 0 })]))).toBe('a definir');
    expect(renderSubject('{valor}', vars([row(), row({ siteCode: 'X', priceCents: 0 })]))).toBe(
      'R$ 240,00 + valor a definir',
    );
    expect(renderBody('{tabela}', vars([row({ priceCents: 0 })]), ['VALUE']).html).toContain(
      '>a\u00a0definir<',
    );
  });

  it('suggests a body that shows the demand, the agreed values and what the executor receives', () => {
    for (const field of ['{executor}', '{projeto}', '{tabela}', '{valores}', '{valor}'])
      expect(DEFAULT_TEMPLATE.body).toContain(field);
  });

  it('escapes what the template and the data say', () => {
    const { html } = renderBody(
      '<b>A & B</b> "{executor}"',
      { ...vars([row()]), executor: '<i>' },
      ['SIGLA'],
    );
    expect(html).toContain('&lt;b&gt;A &amp; B&lt;/b&gt; &quot;&lt;i&gt;&quot;');
    expect(html).not.toContain('<b>');
  });

  it('builds an Outlook draft with to, cc, an encoded subject and both parts', () => {
    const eml = buildEml({
      to: ['a@x.com', 'b@x.com'],
      cc: ['time@x.com'],
      subject: '[Vivo Sirius] Demanda de Pré-Solução',
      html: '<p>Olá</p>',
      text: 'Olá',
    });
    expect(eml).toContain('X-Unsent: 1\r\n');
    expect(eml).toContain('To: a@x.com, b@x.com\r\n');
    expect(eml).toContain('Cc: time@x.com\r\n');
    const subject = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(eml);
    expect(Buffer.from(subject![1], 'base64').toString('utf8')).toBe(
      '[Vivo Sirius] Demanda de Pré-Solução',
    );
    expect(eml).toContain('multipart/alternative');
    const [text, html] = decodedParts(eml);
    expect(text).toBe('Olá');
    expect(html).toContain('<body><p>Olá</p></body>');

    const noOne = buildEml({ to: [], cc: [], subject: 'x', html: '', text: '' });
    expect(noOne).toContain('To: \r\n');
    expect(noOne).not.toContain('Cc:');
  });

  it('finds the work type in the PMO scope or in the scope text', () => {
    expect(workTypeFrom({ workType: 'Lógico' }, null)).toBe('Lógico');
    expect(workTypeFrom(null, 'Escopo: X; Tipo de obra: Físico; Outro: Y')).toBe('Físico');
    expect(workTypeFrom({ workType: '' }, 'Tipo de obra: Físico')).toBe('Físico');
    expect(workTypeFrom(null, null)).toBeNull();
    expect(workTypeFrom('texto', 'sem nada')).toBeNull();
  });

  it('names the file after the site or the count, safe for any disk', () => {
    expect(emlFileName([row()])).toBe('CE588624.eml');
    expect(emlFileName([row({ clientCode: 'A/B:C' })])).toBe('A-B-C.eml');
    expect(emlFileName([row(), row({ siteCode: 'X' }), row({ siteCode: 'Y' })])).toBe(
      '3-sites.eml',
    );
  });
});
