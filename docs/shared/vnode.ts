/** The values one attribute takes across a rendered component tree (defuss-morph VNodes: { type, attributes,
 *  children }), in document order: what a test checks of a component without a DOM.
 *  VERIFIED: protocol.test.ts and both site.test.ts read the panels' and the Demos view's attributes through it. */
export function attributes(node: unknown, name: string): string[] {
  if (Array.isArray(node)) return node.flatMap((n) => attributes(n, name));
  if (!node || typeof node !== 'object') return [];
  const { attributes: own, children } = node as { attributes?: Record<string, unknown>; children?: unknown };
  const value = own?.[name];
  return [...(value === undefined || value === null ? [] : [String(value)]), ...attributes(children, name)];
}
