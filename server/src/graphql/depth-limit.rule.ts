import {
  GraphQLError,
  Kind,
  type ASTNode,
  type FragmentDefinitionNode,
  type SelectionSetNode,
  type ValidationRule,
} from "graphql";

/**
 * Validation rule that rejects queries nested deeper than `maxDepth` levels, BEFORE any resolver runs.
 * Our types are cyclic (Outfit.wears → OutfitWear.outfit → Outfit.wears → ...), so without a limit
 * one small request could ask for an enormous, expensive tree.
 *
 * Depth = number of nested fields: `{ outfits { items { name } } }` has depth 3.
 * Fragments are followed; introspection fields (__schema, __type...) are skipped,
 * because the Apollo Sandbox's own introspection query is deep by design.
 *
 * @param maxDepth - the deepest allowed nesting
 * @returns a GraphQL validation rule for Apollo's `validationRules`
 */
export function depthLimit(maxDepth: number): ValidationRule {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) fragments.set(definition.name.value, definition);
    }

    // Deepest field chain under a selection set; `seen` stops on (invalid) fragment cycles
    function depthOf(selectionSet: SelectionSetNode, seen: Set<string>): number {
      let deepest = 0;
      for (const selection of selectionSet.selections) {
        let depth = 0;
        if (selection.kind === Kind.FIELD) {
          if (selection.name.value.startsWith("__")) continue;
          depth = 1 + (selection.selectionSet ? depthOf(selection.selectionSet, seen) : 0);
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          depth = depthOf(selection.selectionSet, seen);
        } else {
          const name = selection.name.value;
          const fragment = fragments.get(name);
          if (fragment && !seen.has(name)) depth = depthOf(fragment.selectionSet, new Set(seen).add(name));
        }
        deepest = Math.max(deepest, depth);
      }
      return deepest;
    }

    return {
      OperationDefinition(node) {
        const depth = depthOf(node.selectionSet, new Set());
        if (depth > maxDepth) {
          // Apollo answers HTTP 400 with extensions.code GRAPHQL_VALIDATION_FAILED, like any invalid query
          context.reportError(
            new GraphQLError(`Query is too deep: ${depth} levels, the maximum is ${maxDepth}`, {
              nodes: [node as ASTNode],
            })
          );
        }
      },
    };
  };
}
