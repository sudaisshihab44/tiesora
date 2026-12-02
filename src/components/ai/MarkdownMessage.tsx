import React from 'react';

/**
 * Small, dependency-free Markdown renderer for Heritage Inquiries.
 *
 * It renders a deliberately limited subset of Markdown as React elements:
 * headings, bold, italic, inline code, links (http/https only), bullets,
 * numbered lists, blockquotes, and horizontal rules.
 *
 * Raw HTML is never interpreted.
 */

const INLINE_PATTERN =
  /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|~~[^~\n]+~~)/g;

function renderInline(value: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let index = 0;

  for (const match of value.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      nodes.push(value.slice(lastIndex, start));
    }
    const token = match[0];
    const key = `inline-${index++}`;

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-stone-900">
          {renderInline(token.slice(2, -2))}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1))}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-stone-200/70 px-1 py-0.5 font-mono text-[11px] text-stone-800"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={key} className="text-stone-500">
          {renderInline(token.slice(2, -2))}
        </del>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer noopener"
            className="font-medium text-emerald-800 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-950"
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = start + token.length;
  }

  if (lastIndex < value.length) nodes.push(value.slice(lastIndex));
  return nodes;
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'rule' };

function parseBlocks(value: string): Block[] {
  const lines = value.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ type: 'paragraph', text: paragraph.join('\n').trim() });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({ type: 'list', ordered: list.ordered, items: list.items });
    list = null;
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();

    if (!trimmed) {
      flushAll();
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushAll();
      blocks.push({
        type: 'heading',
        level: Math.min(6, heading[1].length),
        text: heading[2],
      });
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushAll();
      blocks.push({ type: 'rule' });
      continue;
    }

    const ordered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (ordered) {
      flushParagraph();
      if (list && !list.ordered) flushList();
      if (!list) list = { ordered: true, items: [] };
      list.items.push(ordered[1]);
      continue;
    }

    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (list && list.ordered) flushList();
      if (!list) list = { ordered: false, items: [] };
      list.items.push(bullet[1]);
      continue;
    }

    const quote = trimmed.match(/^>\s?(.*)$/);
    if (quote) {
      flushAll();
      blocks.push({ type: 'quote', text: quote[1] });
      continue;
    }

    if (list) flushList();
    paragraph.push(line);
  }

  flushAll();
  return blocks;
}

export const MarkdownMessage: React.FC<{
  text: string;
  className?: string;
}> = ({ text, className = '' }) => {
  const blocks = parseBlocks(text);

  return (
    <div className={`heritage-markdown space-y-1.5 ${className}`}>
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          const Tag = block.level <= 2 ? 'h3' : block.level === 3 ? 'h4' : 'h5';
          return (
            <Tag
              key={`heading-${index}`}
              className={`font-bold text-stone-900 ${
                block.level <= 2
                  ? 'text-[13px] pt-0.5'
                  : 'text-[12px] pt-1'
              }`}
            >
              {renderInline(block.text)}
            </Tag>
          );
        }

        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={`list-${index}`}
              className={`space-y-1 pl-4 ${
                block.ordered ? 'list-decimal' : 'list-disc'
              } marker:text-stone-400`}
            >
              {block.items.map((item, itemIndex) => (
                <li key={`item-${index}-${itemIndex}`} className="pl-0.5">
                  {renderInline(item)}
                </li>
              ))}
            </ListTag>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={`quote-${index}`}
              className="border-l-2 border-emerald-300 bg-emerald-50/60 px-3 py-1.5 text-stone-700"
            >
              {renderInline(block.text)}
            </blockquote>
          );
        }

        if (block.type === 'rule') {
          return (
            <hr
              key={`rule-${index}`}
              className="my-2 border-stone-200"
            />
          );
        }

        return (
          <p
            key={`paragraph-${index}`}
            className="whitespace-pre-wrap break-words"
          >
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
};
