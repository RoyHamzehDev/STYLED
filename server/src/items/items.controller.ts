import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
  CATEGORIES,
  COLORS,
  SEASONS,
  STYLES,
  CreateItemSchema,
  ItemFiltersSchema,
  UpdateItemSchema,
  type CreateItemDto,
  type ItemFilters,
  type UpdateItemDto,
} from "@styled/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { ParseIdPipe } from "../common/pipes/parse-id.pipe.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { ApiErrors, ApiIdParam, ApiZodBody } from "../common/swagger.js";
import { ItemsService } from "./items.service.js";

// Every route in this controller requires a logged-in user
@ApiTags("Items")
@ApiBearerAuth()
@Controller("api/items")
@UseGuards(JwtAuthGuard)
export class ItemsController {
  constructor(private readonly items: ItemsService) {}

  // CREATE: POST /api/items
  /**
   * Creates an item (without imageUrl = item without a photo).
   * @param userId - the logged-in user (from the JWT)
   * @param dto - CreateItemSchema fields
   * @returns { item }
   */
  @Post()
  @ApiOperation({ summary: "Add a clothing item (no imageUrl = item without a photo)" })
  @ApiZodBody(CreateItemSchema)
  @ApiResponse({ status: 201, description: "{ item }" })
  @ApiErrors(400, 401)
  async create(
    @UserId() userId: number,
    @Body(new ZodValidationPipe(CreateItemSchema)) dto: CreateItemDto
  ) {
    return { item: await this.items.create(userId, dto) };
  }

  // READ ALL (with optional filters): GET /api/items?category=TOP&season=WINTER
  /**
   * Lists the user's items with optional filters.
   * @param userId - the logged-in user (from the JWT)
   * @param filters - category?, style?, color?, season?, search?
   * @returns { items }
   */
  @Get()
  @ApiOperation({ summary: "List my items, with optional filters" })
  @ApiQuery({ name: "category", required: false, enum: CATEGORIES })
  @ApiQuery({ name: "style", required: false, enum: STYLES })
  @ApiQuery({ name: "color", required: false, enum: COLORS })
  @ApiQuery({ name: "season", required: false, enum: SEASONS })
  @ApiQuery({ name: "search", required: false, type: String, description: "Part of the name" })
  @ApiResponse({ status: 200, description: "{ items }" })
  @ApiErrors(400, 401)
  async findAll(
    @UserId() userId: number,
    @Query(new ZodValidationPipe(ItemFiltersSchema)) filters: ItemFilters
  ) {
    return { items: await this.items.findAll(userId, filters) };
  }

  // READ ONE: GET /api/items/:id (guarded by the controller-level JwtAuthGuard)
  /**
   * One of the user's items.
   * @param userId - the logged-in user (from the JWT)
   * @param id - item id
   * @returns { item }
   * @throws NotFoundException (404) when missing or not the user's
   */
  @Get(":id")
  @ApiOperation({ summary: "One of my items" })
  @ApiIdParam("item")
  @ApiResponse({ status: 200, description: "{ item }" })
  @ApiErrors(400, 401, 404)
  async findOne(@UserId() userId: number, @Param("id", new ParseIdPipe("item")) id: number) {
    return { item: await this.items.findOne(userId, id) };
  }

  // UPDATE: PATCH /api/items/:id
  // Parameter order matters: Nest runs the parameter pipes from the LAST parameter to the first,
  // so the id is declared after the body to be checked first (bad id + bad body → "Invalid item id", like Express)
  /**
   * Partially updates an item (send imageUrl to add a photo later).
   * @param dto - UpdateItemSchema fields
   * @param id - item id
   * @param userId - the logged-in user (from the JWT)
   * @returns { item }
   * @throws NotFoundException (404) when missing or not the user's
   */
  @Patch(":id")
  @ApiOperation({ summary: "Update an item (send imageUrl to add a photo later)" })
  @ApiIdParam("item")
  @ApiZodBody(UpdateItemSchema)
  @ApiResponse({ status: 200, description: "{ item }" })
  @ApiErrors(400, 401, 404)
  async update(
    @Body(new ZodValidationPipe(UpdateItemSchema)) dto: UpdateItemDto,
    @Param("id", new ParseIdPipe("item")) id: number,
    @UserId() userId: number
  ) {
    return { item: await this.items.update(userId, id, dto) };
  }

  // DELETE: DELETE /api/items/:id → 204 with an empty body
  /**
   * Deletes an item.
   * @param userId - the logged-in user (from the JWT)
   * @param id - item id
   * @returns nothing (204)
   * @throws NotFoundException (404) when missing or not the user's
   */
  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({ summary: "Delete an item" })
  @ApiIdParam("item")
  @ApiResponse({ status: 204, description: "Deleted" })
  @ApiErrors(400, 401, 404)
  async remove(@UserId() userId: number, @Param("id", new ParseIdPipe("item")) id: number) {
    await this.items.remove(userId, id);
  }
}
