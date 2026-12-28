// Cheerio's selector engine still imports these predicates from domutils 3.
// domutils 4 delegates them to domhandler, where the same exports live.
export * from 'domutils-current';
export { isTag, isCDATA, isText, isComment, isDocument, hasChildren } from 'domhandler';
