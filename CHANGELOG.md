# [2.9.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.8.2...v2.9.0) (2026-12-22)


### Features

* accept the x-cli table hint in cluster specs ([#82](https://github.com/camunda/camunda-schema-bundler/issues/82)) ([2d9bd17](https://github.com/camunda/camunda-schema-bundler/commit/2d9bd17619314e3eecd3ef218a3355bff68f122b)), closes [#81](https://github.com/camunda/camunda-schema-bundler/issues/81)

## [2.8.2](https://github.com/camunda/camunda-schema-bundler/compare/v2.8.1...v2.8.2) (2026-12-22)


### Bug Fixes

* **metadata:** carry parameter ref description overrides, boolean schemas and media-type examples ([#79](https://github.com/camunda/camunda-schema-bundler/issues/79)) ([889ddc9](https://github.com/camunda/camunda-schema-bundler/commit/889ddc95e7691c2e52d9f9128dfe919200d2825a)), closes [#77](https://github.com/camunda/camunda-schema-bundler/issues/77)

## [2.8.1](https://github.com/camunda/camunda-schema-bundler/compare/v2.8.0...v2.8.1) (2026-12-22)


### Bug Fixes

* **metadata:** forward parameter-level x- extensions in parameter docs ([#80](https://github.com/camunda/camunda-schema-bundler/issues/80)) ([01fc39b](https://github.com/camunda/camunda-schema-bundler/commit/01fc39ba436b3486b761218c2330388c1da8f8ce)), closes [#78](https://github.com/camunda/camunda-schema-bundler/issues/78)

# [2.8.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.7.0...v2.8.0) (2026-12-14)


### Features

* **metadata:** publish parameter docs and component schemas ([#76](https://github.com/camunda/camunda-schema-bundler/issues/76)) ([4e6a67a](https://github.com/camunda/camunda-schema-bundler/commit/4e6a67a5188b965f6eaa1b6bb4560446bd87a868)), closes [#75](https://github.com/camunda/camunda-schema-bundler/issues/75)

# [2.7.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.6.1...v2.7.0) (2026-12-12)


### Features

* add allowInlineTenantVariants for served cluster specs ([#74](https://github.com/camunda/camunda-schema-bundler/issues/74)) ([d766da6](https://github.com/camunda/camunda-schema-bundler/commit/d766da614571f6e3effdef88e08915d4508e4a81)), closes [#73](https://github.com/camunda/camunda-schema-bundler/issues/73)

## [2.6.1](https://github.com/camunda/camunda-schema-bundler/compare/v2.6.0...v2.6.1) (2026-12-01)


### Bug Fixes

* **metadata:** collect body fields from every request media type ([#71](https://github.com/camunda/camunda-schema-bundler/issues/71)) ([5c951de](https://github.com/camunda/camunda-schema-bundler/commit/5c951deea6c2f5db50537857c89756cd1c2613c2)), closes [#70](https://github.com/camunda/camunda-schema-bundler/issues/70)

# [2.6.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.5.1...v2.6.0) (2026-12-01)


### Features

* emit cli command naming per operation in spec-metadata.json ([#67](https://github.com/camunda/camunda-schema-bundler/issues/67)) ([60d277b](https://github.com/camunda/camunda-schema-bundler/commit/60d277b11150208caa4644adcd12a27c1267a906)), closes [#65](https://github.com/camunda/camunda-schema-bundler/issues/65)

## [2.5.1](https://github.com/camunda/camunda-schema-bundler/compare/v2.5.0...v2.5.1) (2026-11-21)


### Bug Fixes

* **metadata:** don't throw on inline request bodies with tenantId ([#58](https://github.com/camunda/camunda-schema-bundler/issues/58)) ([35f75b3](https://github.com/camunda/camunda-schema-bundler/commit/35f75b3c02e7506f51d0c780e97a812e8bbec879))

# [2.5.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.9...v2.5.0) (2026-11-21)


### Features

* **metadata:** add optionalTenantIdInBodyVariants and optionalTenantIdsInBody ([#55](https://github.com/camunda/camunda-schema-bundler/issues/55)) ([8efece5](https://github.com/camunda/camunda-schema-bundler/commit/8efece57a85dbccf0c52d03032a88462e403a4c7)), closes [#54](https://github.com/camunda/camunda-schema-bundler/issues/54) [#47](https://github.com/camunda/camunda-schema-bundler/issues/47)

## [2.4.9](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.8...v2.4.9) (2026-11-14)


### Bug Fixes

* detect optional tenantId inherited through allOf ([#48](https://github.com/camunda/camunda-schema-bundler/issues/48)) ([0a5329e](https://github.com/camunda/camunda-schema-bundler/commit/0a5329e1e74963c282fde7027ca0dbd61d07ed1c)), closes [#47](https://github.com/camunda/camunda-schema-bundler/issues/47)

## [2.4.8](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.7...v2.4.8) (2026-11-14)


### Bug Fixes

* inline path-local $refs in responses maps ([#44](https://github.com/camunda/camunda-schema-bundler/issues/44)) ([ab23d9e](https://github.com/camunda/camunda-schema-bundler/commit/ab23d9e5fee210bfdcb16374f8426b098004ba10)), closes [#39](https://github.com/camunda/camunda-schema-bundler/issues/39) [#41](https://github.com/camunda/camunda-schema-bundler/issues/41)

## [2.4.7](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.6...v2.4.7) (2026-11-12)


### Bug Fixes

* collapse $refs that point into a component subtree ([#42](https://github.com/camunda/camunda-schema-bundler/issues/42)) ([27a45d6](https://github.com/camunda/camunda-schema-bundler/commit/27a45d6200caa211a62e36691575fb4643fece4c))

## [2.4.6](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.5...v2.4.6) (2026-11-10)


### Bug Fixes

* retarget $refs that point inside a component schema ([73a14f6](https://github.com/camunda/camunda-schema-bundler/commit/73a14f6ef3702b661acc6f6a332335b1f36070bf))
* retarget $refs that point inside a component schema ([1da644d](https://github.com/camunda/camunda-schema-bundler/commit/1da644d9b97464af50df5e9193f26be5bbdcb304))

## [2.4.5](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.4...v2.4.5) (2026-08-13)


### Bug Fixes

* inline path-local $refs in parameters arrays ([d766c5f](https://github.com/camunda/camunda-schema-bundler/commit/d766c5ffbcd2309dfa43bf81ba711e3e90f4d8e8))
* inline path-local $refs in parameters arrays ([4aff6d1](https://github.com/camunda/camunda-schema-bundler/commit/4aff6d1cb110381cce196493729169a0df6d03cd))

## [2.4.4](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.3...v2.4.4) (2026-06-15)


### Bug Fixes

* resolve path-local sort/items $refs shared between alias schemas ([c264862](https://github.com/camunda/camunda-schema-bundler/commit/c26486270469ac5652407d60458d15e44f356513))

## [2.4.3](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.2...v2.4.3) (2026-06-09)


### Bug Fixes

* comment formatting ([b74c5f6](https://github.com/camunda/camunda-schema-bundler/commit/b74c5f6aae9d1f598dad0b54d7a2fce7920072c5))
* exclude non-string-typed schemas from semantic-key classification ([8fa97b8](https://github.com/camunda/camunda-schema-bundler/commit/8fa97b807ef9d7fa36f8cca6b8b5d151bf551133))
* exclude non-string-typed schemas from semantic-key classification ([6411a7d](https://github.com/camunda/camunda-schema-bundler/commit/6411a7d1efdda51cf0252e9ff38a34ad8a68e031))

## [2.4.2](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.1...v2.4.2) (2026-05-28)


### Bug Fixes

* sort required arrays in bundled spec for deterministic output ([f2d9f76](https://github.com/camunda/camunda-schema-bundler/commit/f2d9f76deabf7253e7fb10f147eb360bda9925dd)), closes [#35](https://github.com/camunda/camunda-schema-bundler/issues/35)

## [2.4.1](https://github.com/camunda/camunda-schema-bundler/compare/v2.4.0...v2.4.1) (2026-05-07)


### Bug Fixes

* preserve cross-file $ref names through dedup ambiguity ([7a86e5b](https://github.com/camunda/camunda-schema-bundler/commit/7a86e5b478671b93e9afcc64f2a0abe9a00fec35))
* preserve cross-file $ref names through dedup ambiguity ([c452015](https://github.com/camunda/camunda-schema-bundler/commit/c452015c0a51316b53c8907f2166090a57a45e07)), closes [#32](https://github.com/camunda/camunda-schema-bundler/issues/32)

# [2.4.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.3.0...v2.4.0) (2026-05-07)


### Bug Fixes

* disambiguate ambiguous inline schemas via component-level ref context ([0ee1506](https://github.com/camunda/camunda-schema-bundler/commit/0ee150615f206790895426ff3bd48a5b2edad0ba))
* Potential fix for pull request finding ([e551713](https://github.com/camunda/camunda-schema-bundler/commit/e55171380fbb491697c162c9bfee7296f0433918))


### Features

* fail hard when ambiguous inlines cannot be disambiguated ([636287b](https://github.com/camunda/camunda-schema-bundler/commit/636287badbba2cd5e26c7b510aa5d6b1d379e570))

# [2.3.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.2.0...v2.3.0) (2026-05-06)


### Features

* bundle semantic-kinds.json registry alongside spec ([e910412](https://github.com/camunda/camunda-schema-bundler/commit/e9104121edff1a2137896b8c317568d5269db8c6)), closes [camunda/camunda#52322](https://github.com/camunda/camunda/issues/52322) [#28](https://github.com/camunda/camunda-schema-bundler/issues/28)

# [2.2.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.1.0...v2.2.0) (2026-05-05)


### Bug Fixes

* **metadata:** deep-clone vendorExtension object/array values ([82d2adf](https://github.com/camunda/camunda-schema-bundler/commit/82d2adf70250bdb8836316990ef9bd65c59fbd86)), closes [#27](https://github.com/camunda/camunda-schema-bundler/issues/27)
* **metadata:** resolve $ref for requestBody/responses; pick first $ref content entry ([e25989b](https://github.com/camunda/camunda-schema-bundler/commit/e25989bc9c57b4635daaf11c17a419f2327ed8f1))


### Features

* **metadata:** consolidate endpoint metadata into spec-metadata.json ([6312eaa](https://github.com/camunda/camunda-schema-bundler/commit/6312eaaba94886877281dd53192af9cc6400b66d)), closes [#21](https://github.com/camunda/camunda-schema-bundler/issues/21) [camunda/api-test-generator#131](https://github.com/camunda/api-test-generator/issues/131)

# [2.1.0](https://github.com/camunda/camunda-schema-bundler/compare/v2.0.0...v2.1.0) (2026-04-26)


### Features

* **fetch:** support fetching upstream spec by raw commit SHA ([446503c](https://github.com/camunda/camunda-schema-bundler/commit/446503c376837d09536f40916ef37b739b11080b))

# [2.0.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.7.0...v2.0.0) (2026-04-22)


* fix!: change endpointMap to Record<string, string> ([f55f85a](https://github.com/camunda/camunda-schema-bundler/commit/f55f85a52419bdc68d8a7e81aab125ee0058592b))


### Bug Fixes

* updated endpoint map tests ([da37036](https://github.com/camunda/camunda-schema-bundler/commit/da370362a849021a9ed39fe62ea70a1dc6b451f4))
* Updated endpoint-map struct ([d636e60](https://github.com/camunda/camunda-schema-bundler/commit/d636e60da83c681a1c763491ac395777c536d5cb))


### BREAKING CHANGES

* BundleResult.endpointMap is now Record<string, string>

# [1.7.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.6.1...v1.7.0) (2026-04-20)


### Bug Fixes

* added stray yaml checks ([c65b69d](https://github.com/camunda/camunda-schema-bundler/commit/c65b69def9c38d2bb6548957d3447442262a838e))
* address PR review — filter endpointMap to bundled paths and make field required ([8fe3886](https://github.com/camunda/camunda-schema-bundler/commit/8fe38860cabed8207eaa380e1d6722ff06a749d7))
* address PR review — make example runnable from a clean checkout ([2ad31c7](https://github.com/camunda/camunda-schema-bundler/commit/2ad31c7a6c44fe8fe0cbd3c834296813931499bf))
* Changed sort comparator, updated README.md and fixed test ([fc0a63b](https://github.com/camunda/camunda-schema-bundler/commit/fc0a63b338e3601cf940058a0b8c0ff98187bdf1))
* Fixed de-duplication flow, updated README.md and addded root to example/package.json ([fd113db](https://github.com/camunda/camunda-schema-bundler/commit/fd113db64bc05e83a9554eaec9d52c086ca71711))
* Made endpointMap field optional in BundleResult interface, updated example/README.md ([4f0755d](https://github.com/camunda/camunda-schema-bundler/commit/4f0755d748680ff47db3a3330cdfceda15d877ec))
* Removed redundant buildEndpointMap() and using path.posix now to be OS agnostic ([aa95829](https://github.com/camunda/camunda-schema-bundler/commit/aa9582992b1e2954d896e785bed6a6622cbd55b6))
* Updated example/README.md for better upstream output directory cloarification and update outputEndpointMap tests for graceful failure ([1a21bea](https://github.com/camunda/camunda-schema-bundler/commit/1a21bead26823fd8a42d7fca25357028ed64e208))


### Features

* Added mode for generating mapping between endpoint and source .yaml file ([c27ff0f](https://github.com/camunda/camunda-schema-bundler/commit/c27ff0f8865fae5476a1923c27d2fd150f5c3f49))


### Performance Improvements

* **bundle:** hoist bundledPaths/bundledOps out of per-file loop ([49a0194](https://github.com/camunda/camunda-schema-bundler/commit/49a0194bf55355bc5a18688e704c3ad1e207a3ce))

## [1.6.1](https://github.com/camunda/camunda-schema-bundler/compare/v1.6.0...v1.6.1) (2026-04-03)


### Bug Fixes

* remove accidentally committed .tmp-clone gitlink ([d15ff4f](https://github.com/camunda/camunda-schema-bundler/commit/d15ff4f245a9c96c0d9a69450246665d011ba60e))

# [1.6.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.5.0...v1.6.0) (2026-04-03)


### Features

* support pre-8.9 monolithic OpenAPI specifications ([ab40756](https://github.com/camunda/camunda-schema-bundler/commit/ab40756a9dd1b8f85f91fb743581fdd3914e8ef7))

# [1.5.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.4.0...v1.5.0) (2026-03-02)


### Features

* support x-semantic-provider ([abf754d](https://github.com/camunda/camunda-schema-bundler/commit/abf754d7f652c886e7a570964ec00682e1a40a70))

# [1.4.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.3.3...v1.4.0) (2026-03-02)


### Features

* support x-deprecated-enum-members. fixes [#1](https://github.com/camunda/camunda-schema-bundler/issues/1) ([3d6ed58](https://github.com/camunda/camunda-schema-bundler/commit/3d6ed58a9240b3a617814ef39d8b7aeed48837ee))

## [1.3.3](https://github.com/camunda/camunda-schema-bundler/compare/v1.3.2...v1.3.3) (2026-02-17)


### Bug Fixes

* fix deduplication leading to collapsed schemas ([5dc3c3b](https://github.com/camunda/camunda-schema-bundler/commit/5dc3c3b48a6226d9213bac6af1675d2c61f7450c))

## [1.3.2](https://github.com/camunda/camunda-schema-bundler/compare/v1.3.1...v1.3.2) (2026-02-17)


### Bug Fixes

* update README with latest instructions ([8bb4a37](https://github.com/camunda/camunda-schema-bundler/commit/8bb4a370ccade69bcac3ea610eaef7a0b9e4c8e9))

## [1.3.1](https://github.com/camunda/camunda-schema-bundler/compare/v1.3.0...v1.3.1) (2026-02-17)


### Bug Fixes

* force publish ([c453cca](https://github.com/camunda/camunda-schema-bundler/commit/c453cca33f05549e1dd8da2d21d3ddd06b83528e))

# [1.3.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.2.1...v1.3.0) (2026-02-17)


### Bug Fixes

* fix deduplication logic ([e14729f](https://github.com/camunda/camunda-schema-bundler/commit/e14729f5a50aea4cb5e12d7efda59041faac409a))


### Features

* add --version ([0607b87](https://github.com/camunda/camunda-schema-bundler/commit/0607b87b0d25df3dde6126efdd91e82460e94096))

## [1.2.2](https://github.com/camunda/camunda-schema-bundler/compare/v1.2.1...v1.2.2) (2026-02-17)


### Bug Fixes

* fix deduplication logic ([e14729f](https://github.com/camunda/camunda-schema-bundler/commit/e14729f5a50aea4cb5e12d7efda59041faac409a))

## [1.2.1](https://github.com/camunda/camunda-schema-bundler/compare/v1.2.0...v1.2.1) (2026-02-17)


### Bug Fixes

* deterministic schema output fix ([ca24f97](https://github.com/camunda/camunda-schema-bundler/commit/ca24f97bfc56b1bdf09e245d4477dc0115dabf4d))

# [1.2.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.1.2...v1.2.0) (2026-02-14)


### Features

* materialize inline schemas ([9b279b9](https://github.com/camunda/camunda-schema-bundler/commit/9b279b982f1a80a122a5700bf66ceedeee6276c2))

## [1.1.2](https://github.com/camunda/camunda-schema-bundler/compare/v1.1.1...v1.1.2) (2026-02-14)


### Bug Fixes

* support git refs correctly ([5b09fdc](https://github.com/camunda/camunda-schema-bundler/commit/5b09fdc7cf14bf27e5814bc60a80fcfde8a8169d))

## [1.1.1](https://github.com/camunda/camunda-schema-bundler/compare/v1.1.0...v1.1.1) (2026-02-14)


### Bug Fixes

* correctly handle oneOf containing tenantId ([e0b6f2c](https://github.com/camunda/camunda-schema-bundler/commit/e0b6f2c00ee23013610a2e880abbda452582653c))

# [1.1.0](https://github.com/camunda/camunda-schema-bundler/compare/v1.0.0...v1.1.0) (2026-02-14)


### Features

* **metadata:** enrich operation summaries with params, bodyOnly, unionRefs, tenantId ([e5ad40c](https://github.com/camunda/camunda-schema-bundler/commit/e5ad40c572395f24ad5e1c6090da7ccda3c784e8))

# 1.0.0 (2026-02-14)


### Bug Fixes

* disable npm provenance for private repo ([b5d2947](https://github.com/camunda/camunda-schema-bundler/commit/b5d2947af6bbb7c5a86a99641b651390968d4c85))


### Features

* add --auto-ref flag for automatic upstream branch detection ([4e43512](https://github.com/camunda/camunda-schema-bundler/commit/4e43512cd957df9835e02000df4b480c33b1c0f5))

# 1.0.0 (2026-02-14)


### Bug Fixes

* disable npm provenance for private repo ([b5d2947](https://github.com/camunda/camunda-schema-bundler/commit/b5d2947af6bbb7c5a86a99641b651390968d4c85))
