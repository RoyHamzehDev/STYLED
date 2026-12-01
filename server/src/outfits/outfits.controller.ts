import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
  SEASONS,
  CreateOutfitFromPhotoSchema,
  CreateOutfitSchema,
  SurpriseQuerySchema,
  UpdateOutfitSchema,
  type CreateOutfitDto,
  type CreateOutfitFromPhotoDto,
  type SurpriseQueryDto,
  type UpdateOutfitDto,
} from "@styled/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { ParseIdPipe } from "../common/pipes/parse-id.pipe.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { ApiErrors, ApiIdParam, ApiImageUpload, ApiZodBody } from "../common/swagger.js";
import { imageUpload, missingImage } from "../uploads/image-upload.js";
import { UploadSizeFilter } from "../uploads/upload-size.filter.js";
import { OutfitsService } from "./outfits.service.js";

@ApiTags("Outfits")
@ApiBearerAuth()
@Controller("api/outfits")
@UseGuards(JwtAuthGuard)
export class OutfitsController {
  constructor(private readonly outfits: OutfitsService) {}

  // CREATE: POST /api/outfits
  @Post()
  @ApiOperation({ summary: "Save an outfit (1 to 10 of my items)" })
  @ApiZodBody(CreateOutfitSchema)
  @ApiResponse({ status: 201, description: "{ outfit }" })
  @ApiErrors(400, 401)
  async create(
    @UserId() userId: number,
    @Body(new ZodValidationPipe(CreateOutfitSchema)) dto: CreateOutfitDto
  ) {
    return { outfit: await this.outfits.create(userId, dto) };
  }

  // CREATE FROM A PHOTO: POST /api/outfits/from-photo
  // multipart: photo + name, occasion?, itemIds (JSON array), newItems? (JSON array) → 201 { outfit, newItemIds }
  // No AI call here (the user already confirmed the pieces), so no AI guards or rate limit
  @Post("from-photo")
  @ApiOperation({ summary: "Create an outfit from a photo (the photo becomes its private cover; no AI call)" })
  @ApiImageUpload(
    "photo",
    {
      name: { type: "string" },
      occasion: { type: "string" },
      itemIds: { type: "string", description: "JSON array of item ids, e.g. [1,2]" },
      newItems: { type: "string", description: "JSON array of `suggestion` objects from the analysis" },
    },
    ["name", "itemIds"],
  )
  @ApiResponse({ status: 201, description: "{ outfit, newItemIds }" })
  @ApiErrors(400, 401)
  @UseInterceptors(imageUpload("photo"))
  @UseFilters(UploadSizeFilter)
  async createFromPhoto(
    @Body(new ZodValidationPipe(CreateOutfitFromPhotoSchema)) dto: CreateOutfitFromPhotoDto,
    @UploadedFile() photo: Express.Multer.File | undefined,
    @UserId() userId: number
  ) {
    if (!photo) throw missingImage("photo");
    return this.outfits.createFromPhoto(userId, photo.buffer, dto);
  }

  // READ ALL: GET /api/outfits
  @Get()
  @ApiOperation({ summary: "List my outfits (with their items and signed cover link)" })
  @ApiResponse({ status: 200, description: "{ outfits }" })
  @ApiErrors(401)
  async findAll(@UserId() userId: number) {
    return { outfits: await this.outfits.findAll(userId) };
  }

  // SURPRISE ME: GET /api/outfits/surprise?season=WINTER
  // Must stay ABOVE @Get(":id"): Nest registers routes in the order they are declared,
  // otherwise "/surprise" would match ":id" (→ 400 "Invalid outfit id")
  @Get("surprise")
  @ApiOperation({ summary: "Surprise Me: a random suggestion from my wardrobe (not saved)" })
  @ApiQuery({ name: "season", required: false, enum: SEASONS })
  @ApiResponse({ status: 200, description: "{ items }" })
  @ApiErrors(400, 401)
  async surprise(
    @UserId() userId: number,
    @Query(new ZodValidationPipe(SurpriseQuerySchema)) query: SurpriseQueryDto
  ) {
    return { items: await this.outfits.surprise(userId, query) };
  }

  // READ ONE: GET /api/outfits/:id
  @Get(":id")
  @ApiOperation({ summary: "One of my outfits" })
  @ApiIdParam("outfit")
  @ApiResponse({ status: 200, description: "{ outfit }" })
  @ApiErrors(400, 401, 404)
  async findOne(@UserId() userId: number, @Param("id", new ParseIdPipe("outfit")) id: number) {
    return { outfit: await this.outfits.findOne(userId, id) };
  }

  // UPDATE: PATCH /api/outfits/:id
  // Parameter order matters: Nest runs the parameter pipes from the LAST parameter to the first,
  // so the id is declared after the body to be checked first (bad id + bad body → "Invalid outfit id", like Express)
  @Patch(":id")
  @ApiOperation({ summary: "Update an outfit (name, occasion, items, favorite)" })
  @ApiIdParam("outfit")
  @ApiZodBody(UpdateOutfitSchema)
  @ApiResponse({ status: 200, description: "{ outfit }" })
  @ApiErrors(400, 401, 404)
  async update(
    @Body(new ZodValidationPipe(UpdateOutfitSchema)) dto: UpdateOutfitDto,
    @Param("id", new ParseIdPipe("outfit")) id: number,
    @UserId() userId: number
  ) {
    return { outfit: await this.outfits.update(userId, id, dto) };
  }

  // SET OR REPLACE THE COVER: PUT /api/outfits/:id/cover (multipart "photo") → { outfit }
  // The cover is private (signed, expiring coverImageUrl); the old one is deleted from Cloudinary
  @Put(":id/cover")
  @ApiOperation({ summary: "Set or replace the outfit's private cover photo" })
  @ApiIdParam("outfit")
  @ApiImageUpload("photo")
  @ApiResponse({ status: 200, description: "{ outfit }" })
  @ApiErrors(400, 401, 404)
  @UseInterceptors(imageUpload("photo"))
  @UseFilters(UploadSizeFilter)
  async setCover(
    @UploadedFile() photo: Express.Multer.File | undefined,
    @Param("id", new ParseIdPipe("outfit")) id: number,
    @UserId() userId: number
  ) {
    if (!photo) throw missingImage("photo");
    return { outfit: await this.outfits.setCover(userId, id, photo.buffer) };
  }

  // DELETE: DELETE /api/outfits/:id → 204 with an empty body
  @Delete(":id")
  @HttpCode(204)
  @ApiOperation({ summary: "Delete an outfit (its items are kept)" })
  @ApiIdParam("outfit")
  @ApiResponse({ status: 204, description: "Deleted" })
  @ApiErrors(400, 401, 404)
  async remove(@UserId() userId: number, @Param("id", new ParseIdPipe("outfit")) id: number) {
    await this.outfits.remove(userId, id);
  }
}
