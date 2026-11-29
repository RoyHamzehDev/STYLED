import { registerEnumType } from "@nestjs/graphql";
import { Category, Color, PostVisibility, Season, Style } from "../../generated/prisma/enums.js";

// Code-first: TypeScript enums/objects become GraphQL enums only after they are registered.
// We register Prisma's generated enums, so the GraphQL enum values always match the database
// (and the CATEGORIES/STYLES/... lists in @styled/shared, which mirror the same Prisma schema).
registerEnumType(Category, { name: "Category", description: "Kind of clothing item" });
registerEnumType(Style, { name: "Style" });
registerEnumType(Color, { name: "Color" });
registerEnumType(Season, { name: "Season" });
registerEnumType(PostVisibility, { name: "PostVisibility", description: "Who can see a Daily Look" });

export { Category, Color, PostVisibility, Season, Style };
