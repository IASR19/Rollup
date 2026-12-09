import { Box } from '@mui/material';
import { Fragment, useMemo } from 'react';

import { tokens } from '@/theme/tokens';

import { type Inline, parseMarkdown } from './parse-markdown';

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.kind === 'bold' ? (
          <strong key={i}>{p.text}</strong>
        ) : p.kind === 'italic' ? (
          <em key={i}>{p.text}</em>
        ) : p.kind === 'code' ? (
          <Box key={i} component="code" sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '.92em', px: 0.5, borderRadius: 0.5, background: tokens.surfaceMuted }}>
            {p.text}
          </Box>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

/** The bot's answer: React elements only (no HTML is ever injected). */
export function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <Box sx={{ '& > * + *': { mt: 1 }, '& ul, & ol': { m: 0, pl: 2.5 }, '& li + li': { mt: 0.25 } }}>
      {blocks.map((b, i) =>
        b.kind === 'heading' ? (
          <Box key={i} sx={{ fontFamily: tokens.fontDisplay, fontWeight: 800 }}>
            <Inlines parts={b.content} />
          </Box>
        ) : b.kind === 'list' ? (
          <Box key={i} component={b.ordered ? 'ol' : 'ul'}>
            {b.items.map((item, j) => (
              <li key={j}>
                <Inlines parts={item} />
              </li>
            ))}
          </Box>
        ) : (
          <Box key={i} component="p" sx={{ m: 0 }}>
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <Inlines parts={line} />
              </Fragment>
            ))}
          </Box>
        ),
      )}
    </Box>
  );
}
