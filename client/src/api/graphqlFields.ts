// Field lists reused by the GraphQL queries, so every query returns the same object shapes
// as the matching TypeScript types in api/types.ts.

export const ITEM_FIELDS = "id name category styles colors seasons imageUrl wearCount lastWornAt createdAt";

export const WEAR_FIELDS = "id outfitId wornOn note createdAt";

export const LOOK_FIELDS = `id caption postedOn imageUrl createdAt
  outfit { id name }
  wear { id wornOn }
  items { confidence item { ${ITEM_FIELDS} } }`;
