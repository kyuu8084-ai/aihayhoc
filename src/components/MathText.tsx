import katex from 'katex';
import { Fragment } from 'react';

interface MathTextProps {
  text: string;
  className?: string;
}

type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'inline-math'; value: string }
  | { kind: 'block-math'; value: string };

function tokenizeMath(input: string): Segment[] {
  const segments: Segment[] = [];
  const regex = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      segments.push({ kind: 'block-math', value: match[1] });
    } else if (match[2] !== undefined) {
      segments.push({ kind: 'inline-math', value: match[2] });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) });
  }
  return segments;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const boldParts = line.split(/(\*\*[^*]+\*\*)/g);
    const nodes = boldParts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return <strong key={idx} className="font-semibold">{part.slice(2, -2)}</strong>;
      }
      return <Fragment key={idx}>{part}</Fragment>;
    });
    return (
      <Fragment key={lineIdx}>
        {lineIdx > 0 && <br />}
        {nodes}
      </Fragment>
    );
  });
}

export function MathText({ text, className = '' }: MathTextProps) {
  const segments = tokenizeMath(text || '');

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <Fragment key={idx}>{renderInlineFormatting(seg.value)}</Fragment>;
        }
        const html = katex.renderToString(seg.value, {
          displayMode: seg.kind === 'block-math',
          throwOnError: false,
          strict: false,
        });
        return (
          <span
            key={idx}
            className={seg.kind === 'block-math' ? 'block my-2 overflow-x-auto' : 'inline-block align-middle'}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}
