<template>
  <div class="bg-gray-50 text-xs">
    <div class="px-2 py-2">
    <h1 class="text-base font-semibold mb-3">Admin: Homepage &amp; Showcase</h1>

    <div class="bg-white rounded-lg shadow p-3">
      <!-- Tabs -->
      <div class="border-b mb-3">
        <nav class="flex gap-1 sm:gap-3 overflow-x-auto flex-nowrap -mb-px">
          <button
            class="px-2 py-1.5 text-xs border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Homepage' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Homepage'">Homepage</button>
          <button
            class="px-2 py-1.5 text-xs border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Home' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Home'">Home</button>
          <button
            class="px-2 py-1.5 text-xs border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Sidebar' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Sidebar'">Sidebar</button>
          <button
            class="px-2 py-1.5 text-xs border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Release Settings' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Release Settings'">Release Settings</button>
          <button
            class="px-2 py-1.5 text-xs border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Other' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Other'">Other</button>
          <button
            class="px-2 py-1.5 text-xs border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Favicon' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Favicon'">Favicon</button>
          <button
            class="px-3 py-2 border-b-2 whitespace-nowrap shrink-0"
            :class="activeTab==='Sounds' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500'"
            @click="activeTab='Sounds'">Sounds</button>
        </nav>
      </div>

      <!-- Homepage tab -->
      <section v-if="activeTab==='Homepage'" class="space-y-3">
        <!-- Site Logo — the topbar logo shown on every page, not just the homepage; kept as its
             own self-contained upload (like the Favicon tab) rather than bundled into the big
             Save below, since it's site-wide chrome, not homepage content. -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Site Logo</h2>
          <p class="text-[10px] text-gray-500">
            The logo shown in the top-left of every page. PNG, JPEG, GIF, or WEBP — upload an
            animated GIF for a themed event (e.g. Halloween). 3MB max.
          </p>
          <div class="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div class="w-40 h-12 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <img :src="logoPreviewUrl || logoDisplayPath" alt="Site logo preview" class="max-h-full max-w-full object-contain" />
            </div>
            <div class="space-y-1.5 flex-1 min-w-0">
              <input type="file" accept="image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif,image/webp,.webp"
                @change="onLogoFile($event)" class="block w-full text-xs" />
              <div v-if="logoFile" class="text-[10px] text-gray-600 truncate">Selected: {{ logoFile.name }}</div>
            </div>
          </div>
          <div class="flex items-center gap-2 pt-1">
            <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                    :disabled="!logoFile || logoSaving" @click="saveLogo">
              <span v-if="!logoSaving">Save Logo</span><span v-else>Uploading…</span>
            </button>
            <button v-if="logoIsCustom" type="button" class="px-3 py-1.5 text-xs font-semibold rounded-md border hover:bg-gray-50 disabled:opacity-50"
                    :disabled="logoSaving" @click="resetLogo">
              Reset to Default
            </button>
          </div>
        </div>

        <p class="text-xs text-gray-600">
          Upload SVG/PNG/JPEG/GIF/MP4. Files are stored on the server and paths saved in the database.
        </p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <!-- Top Left -->
          <div class="space-y-2">
            <h2 class="text-xs font-semibold">Top Left</h2>
            <p class="text-[10px] text-gray-500">Max size is 374px by 292px</p>
            <div class="aspect-video bg-gray-50 border rounded flex items-center justify-center overflow-hidden">
              <video v-if="(files.topLeft && files.topLeft.type && files.topLeft.type.startsWith('video/')) || /\.mp4($|\?)/i.test(paths.topLeft || '')"
                :src="previewUrls.topLeft || paths.topLeft" :poster="(previewUrls.topLeft && /\.(png|jpe?g|gif|svg)$/i.test(previewUrls.topLeft)) ? previewUrls.topLeft : (/\.(png|jpe?g|gif|svg)$/i.test(paths.topLeft||'') ? paths.topLeft : '')"
                controls preload="metadata" playsinline class="max-h-full max-w-full"></video>
              <img v-else-if="previewUrls.topLeft || paths.topLeft" :src="previewUrls.topLeft || paths.topLeft" alt="Top Left" class="max-h-full max-w-full" />
              <span v-else class="text-gray-400 text-xs">No image</span>
            </div>
                 <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif,video/mp4,.mp4"
                   @change="onFile('topLeft', $event)" class="block w-full text-xs" />
            <div v-if="files.topLeft" class="text-[10px] text-gray-600 truncate">Selected: {{ files.topLeft.name }}</div>
            <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                    v-if="paths.topLeft" @click="clearPath('topLeft')">Clear</button>
          </div>

          <!-- Top Right -->
          <div class="space-y-2">
            <h2 class="text-xs font-semibold">Top Right</h2>
            <p class="text-[10px] text-gray-500">Max size is 374px by 292px</p>
            <div class="aspect-video bg-gray-50 border rounded flex items-center justify-center overflow-hidden">
              <video v-if="(files.topRight && files.topRight.type && files.topRight.type.startsWith('video/')) || /\.mp4($|\?)/i.test(paths.topRight || '')"
                :src="previewUrls.topRight || paths.topRight" :poster="(previewUrls.topRight && /\.(png|jpe?g|gif|svg)$/i.test(previewUrls.topRight)) ? previewUrls.topRight : (/\.(png|jpe?g|gif|svg)$/i.test(paths.topRight||'') ? paths.topRight : '')"
                controls preload="metadata" playsinline class="max-h-full max-w-full"></video>
              <img v-else-if="previewUrls.topRight || paths.topRight" :src="previewUrls.topRight || paths.topRight" alt="Top Right" class="max-h-full max-w-full" />
              <span v-else class="text-gray-400 text-xs">No image</span>
            </div>
                 <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif,video/mp4,.mp4"
                   @change="onFile('topRight', $event)" class="block w-full text-xs" />
            <div v-if="files.topRight" class="text-[10px] text-gray-600 truncate">Selected: {{ files.topRight.name }}</div>
            <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                    v-if="paths.topRight" @click="clearPath('topRight')">Clear</button>
          </div>

          <!-- Bottom Left -->
          <div class="space-y-2">
            <h2 class="text-xs font-semibold">Bottom Left</h2>
            <p class="text-[10px] text-gray-500">Max size is 374px by 292px</p>
            <div class="aspect-video bg-gray-50 border rounded flex items-center justify-center overflow-hidden">
              <video v-if="(files.bottomLeft && files.bottomLeft.type && files.bottomLeft.type.startsWith('video/')) || /\.mp4($|\?)/i.test(paths.bottomLeft || '')"
                :src="previewUrls.bottomLeft || paths.bottomLeft" :poster="(previewUrls.bottomLeft && /\.(png|jpe?g|gif|svg)$/i.test(previewUrls.bottomLeft)) ? previewUrls.bottomLeft : (/\.(png|jpe?g|gif|svg)$/i.test(paths.bottomLeft||'') ? paths.bottomLeft : '')"
                controls preload="metadata" playsinline class="max-h-full max-w-full"></video>
              <img v-else-if="previewUrls.bottomLeft || paths.bottomLeft" :src="previewUrls.bottomLeft || paths.bottomLeft" alt="Bottom Left" class="max-h-full max-w-full" />
              <span v-else class="text-gray-400 text-xs">No image</span>
            </div>
                 <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif,video/mp4,.mp4"
                   @change="onFile('bottomLeft', $event)" class="block w-full text-xs" />
            <div v-if="files.bottomLeft" class="text-[10px] text-gray-600 truncate">Selected: {{ files.bottomLeft.name }}</div>
            <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                    v-if="paths.bottomLeft" @click="clearPath('bottomLeft')">Clear</button>
          </div>

          <!-- Bottom Right removed — now managed in the Sidebar tab -->
          <div class="space-y-2 border rounded-md p-3 bg-gray-50">
            <h2 class="text-xs font-semibold text-gray-400">Bottom Right</h2>
            <p class="text-[10px] text-gray-400">The Bottom Right image has been moved to the <button type="button" class="underline text-indigo-500" @click="activeTab='Sidebar'">Sidebar tab</button> as "Bottom Spotlight".</p>
          </div>
        </div>

        <div class="mt-2">
          <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="saveAll">
            <span v-if="!saving">Save</span><span v-else>Saving…</span>
          </button>
        </div>
      </section>

      <!-- Home tab (formerly Showcase) -->
      <section v-if="activeTab==='Home'" class="space-y-3">
        <!-- Showcase image — compact -->
        <div class="border rounded-md p-3 space-y-1.5">
          <h2 class="text-xs font-semibold">Showcase Image / Video</h2>
          <div class="flex items-center gap-3">
            <div class="w-40 h-24 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <video v-if="(showcaseFile && showcaseFile.type && showcaseFile.type.startsWith('video/')) || /\.mp4($|\?)/i.test(showcasePath || '')"
                :src="previewUrls.showcase || showcasePath"
                :poster="(previewUrls.showcase && /\.(png|jpe?g|gif|svg)$/i.test(previewUrls.showcase)) ? previewUrls.showcase : (showcasePosterPath || (/\.(png|jpe?g|gif|svg)$/i.test(showcasePath||'') ? showcasePath : ''))"
                preload="metadata" playsinline class="max-h-full max-w-full object-contain"></video>
              <img v-else-if="previewUrls.showcase || showcasePath" :src="previewUrls.showcase || showcasePath" alt="Showcase" class="max-h-full max-w-full object-contain" />
              <span v-else class="text-gray-400 text-xs">None</span>
            </div>
            <div class="space-y-1 min-w-0">
              <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif,video/mp4,.mp4"
                @change="onShowcaseFile($event)" class="block w-full text-xs" />
              <div v-if="showcaseFile" class="text-[10px] text-gray-600 truncate">{{ showcaseFile.name }}</div>
              <div class="flex gap-2">
                <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                        v-if="showcasePath" @click="clearShowcase()">Clear</button>
                <button class="px-3 py-1 text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="saveShowcase">
                  <span v-if="!saving">Save</span><span v-else>Saving…</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- 4 Home Images -->
        <div>
          <h2 class="text-xs font-semibold mb-2">Home Page Images</h2>
          <p class="text-xs text-gray-500 mb-2">These 4 images display in the main content area of the newsite home page. Each can link to a page or custom URL.</p>
          <div class="space-y-2">
            <div v-for="n in 4" :key="n" class="border rounded-md p-2 space-y-2">
              <h3 class="text-xs font-medium">Image {{ n }}</h3>
              <div class="flex items-center gap-3">
                <div class="w-32 h-32 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
                  <img v-if="previewUrls['homeImage' + n] || homeImages[n].path"
                    :src="previewUrls['homeImage' + n] || homeImages[n].path"
                    :alt="'Home Image ' + n"
                    class="max-h-full max-w-full object-contain" />
                  <span v-else class="text-gray-400 text-xs">None</span>
                </div>
                <div class="space-y-1.5 flex-1 min-w-0">
                  <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif"
                    @change="onHomeImageFile(n, $event)" class="block w-full text-xs" />
                  <p class="text-[10px] text-gray-500">Max size is 374px by 292px</p>
                  <div v-if="homeImageFiles[n]" class="text-[10px] text-gray-600 truncate">{{ homeImageFiles[n].name }}</div>
                  <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                          v-if="homeImages[n].path" @click="clearHomeImage(n)">Clear</button>
                  <div class="flex flex-col gap-1">
                    <label class="text-xs font-medium">Link to</label>
                    <select v-model="homeImages[n].linkPreset" @change="onLinkPresetChange(n)" class="block w-full border rounded-md px-2 py-1.5 text-sm">
                      <option value="">— None —</option>
                      <option value="my-cworld">My cWorld</option>
                      <option value="cmart">cMart</option>
                      <option value="games">Games</option>
                      <option value="win-wheel">Win Wheel</option>
                      <option value="winball">Winball</option>
                      <option value="lottery">Lottery</option>
                      <option value="auctions">Auctions</option>
                      <option value="gtoons-clash">gToons Clash</option>
                      <option value="news">News</option>
                      <option value="earn-points">Earn Points</option>
                      <option value="tutorial">Tutorial</option>
                      <option value="reorbit-round-up">ReOrbit Round-Up</option>
                      <option value="custom">Custom URL…</option>
                    </select>
                    <input v-if="homeImages[n].linkPreset === 'custom'"
                      type="url" v-model="homeImages[n].link"
                      placeholder="https://example.com"
                      class="block w-full border rounded-md px-2 py-1.5 text-sm mt-1" />
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class="mt-3">
            <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="saveHomeImages">
              <span v-if="!saving">Save Home Images</span><span v-else>Saving…</span>
            </button>
          </div>
        </div>
      </section>

      <!-- Sidebar tab -->
      <section v-if="activeTab==='Sidebar'" class="space-y-3">
        <p class="text-xs text-gray-600">
          Configure the bottom spotlight image shown in the site sidebar.
        </p>

        <!-- Bottom Spotlight -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Bottom Spotlight</h2>
          <p class="text-[10px] text-gray-500">Size should be 757px by 254px.</p>
          <div class="flex items-center gap-3">
            <div class="w-48 h-20 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <video v-if="(files.bottomRight && files.bottomRight.type && files.bottomRight.type.startsWith('video/')) || /\.mp4($|\?)/i.test(paths.bottomRight || '')"
                :src="previewUrls.bottomRight || paths.bottomRight"
                controls preload="metadata" playsinline class="max-h-full max-w-full"></video>
              <img v-else-if="previewUrls.bottomRight || paths.bottomRight" :src="previewUrls.bottomRight || paths.bottomRight" alt="Bottom Spotlight" class="max-h-full max-w-full object-contain" />
              <span v-else class="text-gray-400 text-xs">No image</span>
            </div>
            <div class="space-y-1.5 flex-1 min-w-0">
              <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif,video/mp4,.mp4"
                @change="onFile('bottomRight', $event)" class="block w-full text-xs" />
              <div v-if="files.bottomRight" class="text-[10px] text-gray-600 truncate">Selected: {{ files.bottomRight.name }}</div>
              <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                      v-if="paths.bottomRight" @click="clearPath('bottomRight')">Clear</button>
            </div>
          </div>

          <!-- Link options -->
          <div class="flex flex-col gap-1 mt-2">
            <label class="text-xs font-medium">Link to</label>
            <select v-model="bottomSpotlightLinkPreset" @change="onBottomSpotlightPresetChange" class="block w-full border rounded-md px-2 py-1.5 text-sm">
              <option value="">— None —</option>
              <option value="my-cworld">My cWorld</option>
              <option value="cmart">cMart</option>
              <option value="games">Games</option>
              <option value="win-wheel">Win Wheel</option>
              <option value="winball">Winball</option>
              <option value="lottery">Lottery</option>
              <option value="auctions">Auctions</option>
              <option value="gtoons-clash">gToons Clash</option>
              <option value="reorbit-round-up">ReOrbit Round-Up</option>
              <option value="custom">Custom URL…</option>
            </select>
            <input v-if="bottomSpotlightLinkPreset === 'custom'"
              type="url" v-model="bottomSpotlightLink"
              placeholder="https://example.com"
              class="block w-full border rounded-md px-2 py-1.5 text-sm mt-1" />
            <p v-if="bottomSpotlightLinkPreset === 'winball'" class="text-[10px] text-indigo-600 mt-1">
              The Winball prize cToon overlay will be shown on the frontend.
            </p>
          </div>
        </div>

        <!-- Middle Sidebar -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Middle Sidebar</h2>
          <p class="text-[10px] text-gray-500">Up to 3 images displayed in the middle sidebar area. Each can link to a page or custom URL.</p>
          <p class="text-[10px] text-gray-500">Images must be 757px wide. Total height across all uploaded images must equal 1668px. Split evenly: 1 image = 1668px tall, 2 images = 834px each, 3 images = 556px each. You don't have to do evenly split heights, they just need to total up to 1668px.</p>
          <div class="space-y-2">
            <div v-for="n in 3" :key="n" class="border rounded-md p-2 space-y-1.5">
              <h3 class="text-xs font-medium">Image {{ n }}</h3>
              <div class="flex items-center gap-3">
                <div class="w-32 h-20 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
                  <img v-if="previewUrls['middleSidebar' + n] || middleSidebarImages[n].path"
                    :src="previewUrls['middleSidebar' + n] || middleSidebarImages[n].path"
                    :alt="'Middle Sidebar Image ' + n"
                    class="max-h-full max-w-full object-contain" />
                  <span v-else class="text-gray-400 text-xs">None</span>
                </div>
                <div class="space-y-1.5 flex-1 min-w-0">
                  <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif"
                    @change="onMiddleSidebarFile(n, $event)" class="block w-full text-xs" />
                  <p class="text-[10px] text-gray-500">Max width of 757px.</p>
                  <div v-if="middleSidebarFiles[n]" class="text-[10px] text-gray-600 truncate">{{ middleSidebarFiles[n].name }}</div>
                  <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                          v-if="middleSidebarImages[n].path" @click="clearMiddleSidebar(n)">Clear</button>
                  <div class="flex flex-col gap-1">
                    <label class="text-xs font-medium">Link to</label>
                    <select v-model="middleSidebarImages[n].linkPreset" @change="onMiddleSidebarPresetChange(n)" class="block w-full border rounded-md px-2 py-1.5 text-sm">
                      <option value="">— None —</option>
                      <option value="my-cworld">My cWorld</option>
                      <option value="cmart">cMart</option>
                      <option value="games">Games</option>
                      <option value="win-wheel">Win Wheel</option>
                      <option value="winball">Winball</option>
                      <option value="lottery">Lottery</option>
                      <option value="auctions">Auctions</option>
                      <option value="gtoons-clash">gToons Clash</option>
                      <option value="news">News</option>
                      <option value="earn-points">Earn Points</option>
                      <option value="tutorial">Tutorial</option>
                      <option value="reorbit-round-up">ReOrbit Round-Up</option>
                      <option value="custom">Custom URL…</option>
                    </select>
                    <input v-if="middleSidebarImages[n].linkPreset === 'custom'"
                      type="url" v-model="middleSidebarImages[n].link"
                      placeholder="https://example.com"
                      class="block w-full border rounded-md px-2 py-1.5 text-sm mt-1" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="mt-2">
          <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="saveSidebar">
            <span v-if="!saving">Save Sidebar</span><span v-else>Saving…</span>
          </button>
        </div>
      </section>

      <!-- Release Settings tab -->
      <section v-if="activeTab==='Release Settings'" class="space-y-3 max-w-md">
        <p class="text-xs text-gray-600">Configure staged release defaults for all cToons.</p>
        <div class="flex flex-col gap-1">
          <label class="text-xs font-medium">Initial Release %</label>
          <input type="number" v-model.number="releasePercent" min="0" max="100" class="border rounded-md px-2 py-1.5 text-sm" />
          <p class="text-[10px] text-gray-500">Percent of total released at the initial time (min 1 unit enforced at runtime).</p>
        </div>
        <div class="flex flex-col gap-1">
          <label class="text-xs font-medium">Delay (hours) to Final Release</label>
          <input type="number" v-model.number="delayHours" min="1" max="72" class="border rounded-md px-2 py-1.5 text-sm" />
          <p class="text-[10px] text-gray-500">Hours after initial release when the remaining quantity is released.</p>
        </div>
        <div>
          <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="saveReleaseSettings">
            <span v-if="!saving">Save</span><span v-else>Saving…</span>
          </button>
        </div>
      </section>

      <!-- Other tab -->
      <section v-if="activeTab==='Other'" class="space-y-3">
        <p class="text-xs text-gray-600">
          Configure additional page images.
        </p>

        <!-- News image -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">News</h2>
          <p class="text-[10px] text-gray-500">Image displayed on the News page.</p>
          <div class="flex items-center gap-3">
            <div class="w-48 h-32 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <img v-if="previewUrls.news || newsPath" :src="previewUrls.news || newsPath" alt="News" class="max-h-full max-w-full object-contain" />
              <span v-else class="text-gray-400 text-xs">No image</span>
            </div>
            <div class="space-y-1.5 flex-1 min-w-0">
              <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif"
                @change="onNewsFile($event)" class="block w-full text-xs" />
              <div v-if="newsFile" class="text-[10px] text-gray-600 truncate">Selected: {{ newsFile.name }}</div>
              <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                      v-if="newsPath" @click="clearNews()">Clear</button>
            </div>
          </div>
        </div>

        <!-- Earn Points image -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Earn Points</h2>
          <p class="text-[10px] text-gray-500">Image displayed on the Earn Points page.</p>
          <div class="flex items-center gap-3">
            <div class="w-48 h-32 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <img v-if="previewUrls.earnPoints || earnPointsPath" :src="previewUrls.earnPoints || earnPointsPath" alt="Earn Points" class="max-h-full max-w-full object-contain" />
              <span v-else class="text-gray-400 text-xs">No image</span>
            </div>
            <div class="space-y-1.5 flex-1 min-w-0">
              <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif"
                @change="onEarnPointsFile($event)" class="block w-full text-xs" />
              <div v-if="earnPointsFile" class="text-[10px] text-gray-600 truncate">Selected: {{ earnPointsFile.name }}</div>
              <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                      v-if="earnPointsPath" @click="clearEarnPoints()">Clear</button>
            </div>
          </div>
        </div>

        <!-- Label image -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Label Image</h2>
          <p class="text-[10px] text-gray-500">Image displayed as the orbit label on the newsite template (replaces the default orbit-label.gif).</p>
          <div class="flex items-center gap-3">
            <div class="w-48 h-32 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <img v-if="previewUrls.label || labelPath" :src="previewUrls.label || labelPath" alt="Label" class="max-h-full max-w-full object-contain" />
              <span v-else class="text-gray-400 text-xs">No image (uses default)</span>
            </div>
            <div class="space-y-1.5 flex-1 min-w-0">
              <input type="file" accept=".svg,image/svg+xml,image/png,image/jpeg,.jpg,.jpeg,.png,image/gif,.gif"
                @change="onLabelFile($event)" class="block w-full text-xs" />
              <div v-if="labelFile" class="text-[10px] text-gray-600 truncate">Selected: {{ labelFile.name }}</div>
              <button type="button" class="px-2 py-1 text-[11px] border rounded-md hover:bg-gray-50"
                      v-if="labelPath" @click="clearLabel()">Clear</button>
            </div>
          </div>
        </div>

        <div class="mt-2">
          <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50" :disabled="saving" @click="saveOther">
            <span v-if="!saving">Save</span><span v-else>Saving…</span>
          </button>
        </div>
      </section>

      <!-- Sounds tab -->
      <section v-if="activeTab==='Sounds'" class="space-y-3 max-w-2xl">
        <p class="text-xs text-gray-600">
          The "haptic sound" click blip played when visitors click a button, recreating the
          original Cartoon Orbit's button feedback. Upload clips to the library below, then
          assign one to the site-wide default and/or any individual main-nav button.
        </p>

        <!-- Presets -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Presets</h2>
          <p class="text-[10px] text-gray-500">
            Save the whole set of button-sound assignments below as a named preset (e.g. "Default",
            "Halloween"), then switch between them any time — nothing is lost when you swap.
          </p>

          <div v-if="soundPresets.length" class="space-y-1.5">
            <div v-for="p in soundPresets" :key="p.id" class="flex items-center gap-2 border rounded p-1.5">
              <span class="text-xs flex-1 min-w-0 truncate font-medium">
                {{ p.name }}
                <span v-if="p.id === activeSoundPresetId" class="ml-1 text-[10px] font-semibold text-white bg-indigo-600 rounded px-1.5 py-0.5">ACTIVE</span>
              </span>
              <button type="button" class="px-2 py-1 text-[11px] rounded-md border hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                      :disabled="p.id === activeSoundPresetId || presetBusy" @click="activatePreset(p)">
                {{ presetActivatingId === p.id ? 'Switching…' : 'Switch to this' }}
              </button>
              <button type="button" class="px-2 py-1 text-[11px] rounded-md border hover:bg-gray-50"
                      :disabled="presetBusy" @click="renamePreset(p)">Rename</button>
              <button type="button" class="px-2 py-1 text-[11px] rounded-md border hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                      :disabled="p.id === activeSoundPresetId || presetBusy"
                      :title="p.id === activeSoundPresetId ? 'Switch to another preset first' : ''"
                      @click="deletePreset(p)">Delete</button>
            </div>
          </div>
          <p v-else class="text-[10px] text-gray-400">No presets yet.</p>

          <div class="flex flex-col sm:flex-row gap-2 pt-2 border-t items-start sm:items-center">
            <input v-model="newPresetName" type="text" placeholder="New preset name (e.g. Halloween)" maxlength="60"
              class="border rounded p-1.5 text-xs flex-1 min-w-0" />
            <label class="flex items-center gap-1 text-[11px] text-gray-600 shrink-0">
              <input v-model="newPresetCloneCurrent" type="checkbox" />
              Start from current sounds
            </label>
            <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                    :disabled="!newPresetName.trim() || presetBusy" @click="createPreset">
              {{ presetBusy ? 'Saving…' : 'Create Preset' }}
            </button>
          </div>
        </div>

        <!-- Sound Library -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Sound Library</h2>
          <p class="text-[10px] text-gray-500">MP3, OGG, or WAV. 3MB max, 3 seconds max duration — these can end up playing on every click site-wide.</p>

          <div v-if="soundLibrary.length" class="space-y-1.5">
            <div v-for="s in soundLibrary" :key="s.id" class="flex items-center gap-2 border rounded p-1.5">
              <audio :src="s.path" controls preload="none" class="h-8"></audio>
              <span class="text-xs flex-1 min-w-0 truncate">{{ s.label }}</span>
              <button type="button" class="px-2 py-1 text-[11px] rounded-md border hover:bg-gray-50"
                      :disabled="librarySaving" @click="deleteLibrarySound(s)">
                Delete
              </button>
            </div>
          </div>
          <p v-else class="text-[10px] text-gray-400">No sounds uploaded yet.</p>

          <div class="flex flex-col sm:flex-row gap-2 pt-2 border-t">
            <input v-model="newSoundLabel" type="text" placeholder="Label (e.g. Classic Blip)" maxlength="60"
              class="border rounded p-1.5 text-xs flex-1 min-w-0" />
            <input type="file" accept=".mp3,.ogg,.wav,audio/mpeg,audio/ogg,audio/wav"
              @change="onNewSoundFile($event)" class="block text-xs" />
            <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                    :disabled="!newSoundFile || !newSoundLabel.trim() || librarySaving" @click="uploadLibrarySound">
              <span v-if="!librarySaving">Add to Library</span><span v-else>Uploading…</span>
            </button>
          </div>
        </div>

        <!-- Assignments -->
        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Button Sounds</h2>
          <p class="text-[10px] text-gray-500">Assign a library sound to the default (every button) or to one specific main-nav button. Unassigned nav buttons use the default.</p>

          <div class="divide-y">
            <div v-for="slot in NAV_SOUND_SLOTS" :key="slot.key" class="flex items-center gap-2 py-1.5">
              <span class="text-xs flex-1" :class="{ 'font-semibold': slot.key === 'default' }">{{ slot.label }}</span>
              <select :value="assignments[slot.key] || ''" :disabled="assignSaving[slot.key]"
                @change="assignSlot(slot.key, $event.target.value || null)"
                class="border rounded p-1 text-xs w-44">
                <option value="">{{ slot.key === 'default' ? 'Bundled default' : 'Use default' }}</option>
                <option v-for="s in soundLibrary" :key="s.id" :value="s.id">{{ s.label }}</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      <!-- Favicon tab -->
      <section v-if="activeTab==='Favicon'" class="space-y-3">
        <p class="text-xs text-gray-600">
          Upload one image (PNG, JPG, or WEBP) and it will replace the site's favicon and all
          meta/touch icons used site-wide. It will be automatically cropped to a centered square.
          Changes may take a minute to appear everywhere due to browser caching.
        </p>

        <div class="border rounded-md p-3 space-y-2">
          <h2 class="text-xs font-semibold">Master Icon Image</h2>
          <div class="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <div class="relative w-32 h-32 bg-gray-50 border rounded flex items-center justify-center overflow-hidden shrink-0">
              <img v-if="faviconPreviewUrl || faviconSourcePath" :src="faviconPreviewUrl || faviconSourcePath" alt="Favicon preview" class="max-h-full max-w-full object-contain" @load="onFaviconPreviewLoad" />
              <span v-else class="text-gray-400 text-xs">No image</span>
              <!-- Square crop-boundary overlay so admins can see what will be kept before saving -->
              <div v-if="faviconPreviewUrl" class="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div class="border-2 border-dashed border-indigo-500/80" :style="cropOverlayStyle"></div>
              </div>
            </div>
            <div class="space-y-1.5 flex-1 min-w-0">
              <label for="favicon-file-input" class="block text-xs font-medium">Choose image</label>
              <input id="favicon-file-input" type="file" accept="image/png,image/jpeg,.jpg,.jpeg,.png,image/webp,.webp"
                @change="onFaviconFile($event)" class="block w-full text-xs" />
              <p v-if="faviconPreviewUrl" class="text-[10px] text-gray-500">
                Dashed box shows the centered square that will be used — anything outside it is cropped away.
              </p>
              <div v-if="faviconFile" class="text-[10px] text-gray-600 truncate">Selected: {{ faviconFile.name }}</div>
            </div>
          </div>

          <!-- A handful of representative generated sizes — not all ~20, to keep this usable on mobile -->
          <div v-if="faviconPreviewUrl" class="flex items-end gap-3 pt-2">
            <div v-for="s in [16, 32, 96, 180]" :key="s" class="flex flex-col items-center gap-1">
              <img :src="faviconPreviewUrl" :style="{ width: Math.min(s, 64) + 'px', height: Math.min(s, 64) + 'px' }" class="object-cover border rounded" :alt="s + 'px preview'" />
              <span class="text-[10px] text-gray-500">{{ s }}px</span>
            </div>
          </div>

          <div class="mt-2">
            <button class="px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-2" :disabled="!faviconFile || faviconSaving" @click="saveFavicon">
              <svg v-if="faviconSaving" class="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
              </svg>
              <span v-if="!faviconSaving">Save Favicon</span><span v-else>Generating icons… this can take a few seconds</span>
            </button>
          </div>
        </div>
      </section>

      <div v-if="toast" :class="['fixed bottom-4 left-1/2 -translate-x-1/2 px-3 py-2 text-xs rounded-md',
                                 toast.type==='error'?'bg-red-100 text-red-700':'bg-green-100 text-green-700']">
        {{ toast.msg }}
      </div>
    </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onBeforeUnmount } from 'vue'
import { NAV_SOUND_SLOTS } from '@/utils/navSoundSlots'

const PAGE_LINKS = {
  'my-cworld':   '/my-cworld',
  'cmart':       '/cmart',
  'games':       '/games',
  'win-wheel':   '/winwheel',
  'winball':     '/winball',
  'lottery':     '/lottery',
  'auctions':    '/AuctionHouse',
  'gtoons-clash':'/gtoons-clash',
  'news':        '/news',
  'earn-points': '/earnpoints',
  'tutorial':    '/tutorial',
  'reorbit-round-up': '/reorbit-round-up'
}

const activeTab = ref('Homepage')

const paths = ref({ topLeft:'', bottomLeft:'', topRight:'', bottomRight:'' })
const files = ref({ topLeft:null, bottomLeft:null, topRight:null, bottomRight:null })
const previewUrls = ref({ topLeft:null, bottomLeft:null, topRight:null, bottomRight:null, showcase:null, homeImage1:null, homeImage2:null, homeImage3:null, homeImage4:null, middleSidebar1:null, middleSidebar2:null, middleSidebar3:null, news:null, earnPoints:null, label:null })

const newsPath = ref('')
const newsFile = ref(null)

const earnPointsPath = ref('')
const earnPointsFile = ref(null)

const labelPath = ref('')
const labelFile = ref(null)

const showcasePath = ref('')
const showcaseFile = ref(null)
const showcasePosterPath = ref('')

// Home images state (1-indexed, index 0 unused)
const homeImages = reactive({
  1: { path: '', link: '', linkPreset: '' },
  2: { path: '', link: '', linkPreset: '' },
  3: { path: '', link: '', linkPreset: '' },
  4: { path: '', link: '', linkPreset: '' }
})
const homeImageFiles = reactive({ 1: null, 2: null, 3: null, 4: null })

// Bottom spotlight link state
const bottomSpotlightLink = ref('')
const bottomSpotlightLinkPreset = ref('')

// Middle sidebar images state (1-indexed, index 0 unused)
const middleSidebarImages = reactive({
  1: { path: '', link: '', linkPreset: '' },
  2: { path: '', link: '', linkPreset: '' },
  3: { path: '', link: '', linkPreset: '' }
})
const middleSidebarFiles = reactive({ 1: null, 2: null, 3: null })

const saving = ref(false)
const toast  = ref(null)

// Sounds tab state
const soundLibrary = ref([])       // [{ id, label, path, createdAt }]
const newSoundLabel = ref('')
const newSoundFile = ref(null)
const librarySaving = ref(false)
const assignments = ref({})        // { [slotKey]: soundId }
const assignSaving = reactive({})  // { [slotKey]: boolean }

// Sound presets state
const soundPresets = ref([])        // [{ id, name, uiClickSoundPath, uiNavButtonSounds }]
const activeSoundPresetId = ref(null)
const newPresetName = ref('')
const newPresetCloneCurrent = ref(true)
const presetBusy = ref(false)
const presetActivatingId = ref('')

async function loadPresets() {
  try {
    const res = await $fetch('/api/admin/sound-presets')
    soundPresets.value = res?.presets || []
    activeSoundPresetId.value = res?.activeUiSoundPresetId || null
  } catch {}
}

async function createPreset() {
  const name = newPresetName.value.trim()
  if (!name) return
  presetBusy.value = true; toast.value = null
  try {
    await $fetch('/api/admin/sound-presets', { method: 'POST', body: { name, cloneFromCurrent: newPresetCloneCurrent.value } })
    newPresetName.value = ''
    await loadPresets()
    toast.value = { type: 'ok', msg: `Preset "${name}" created.` }
  } catch (e) {
    toast.value = { type: 'error', msg: e?.data?.statusMessage || 'Failed to create preset' }
  } finally {
    presetBusy.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function renamePreset(p) {
  const name = (prompt('Rename preset', p.name) || '').trim()
  if (!name || name === p.name) return
  presetBusy.value = true; toast.value = null
  try {
    await $fetch(`/api/admin/sound-presets/${p.id}`, { method: 'PUT', body: { name } })
    await loadPresets()
  } catch (e) {
    toast.value = { type: 'error', msg: e?.data?.statusMessage || 'Failed to rename preset' }
  } finally {
    presetBusy.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function activatePreset(p) {
  if (p.id === activeSoundPresetId.value) return
  presetActivatingId.value = p.id; presetBusy.value = true; toast.value = null
  try {
    await $fetch(`/api/admin/sound-presets/${p.id}/activate`, { method: 'POST' })
    activeSoundPresetId.value = p.id
    await loadAssignments()
    toast.value = { type: 'ok', msg: `Switched to "${p.name}".` }
  } catch (e) {
    toast.value = { type: 'error', msg: e?.data?.statusMessage || 'Failed to switch preset' }
  } finally {
    presetActivatingId.value = ''; presetBusy.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function deletePreset(p) {
  if (p.id === activeSoundPresetId.value) return
  if (!confirm(`Delete preset "${p.name}"? This can't be undone.`)) return
  presetBusy.value = true; toast.value = null
  try {
    await $fetch(`/api/admin/sound-presets/${p.id}`, { method: 'DELETE' })
    await loadPresets()
    toast.value = { type: 'ok', msg: 'Preset deleted.' }
  } catch (e) {
    toast.value = { type: 'error', msg: e?.data?.statusMessage || 'Failed to delete preset' }
  } finally {
    presetBusy.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

function onNewSoundFile(e) {
  newSoundFile.value = e.target.files?.[0] || null
}

async function loadLibrary() {
  try {
    soundLibrary.value = await $fetch('/api/admin/global-config/ui-sounds')
  } catch {}
}

async function loadAssignments() {
  try {
    const cfg = await $fetch('/api/global-config')
    const idByPath = Object.fromEntries(soundLibrary.value.map(s => [s.path, s.id]))
    const next = {}
    if (cfg?.uiClickSoundPath && idByPath[cfg.uiClickSoundPath]) next.default = idByPath[cfg.uiClickSoundPath]
    for (const [key, path] of Object.entries(cfg?.uiNavButtonSounds || {})) {
      if (idByPath[path]) next[key] = idByPath[path]
    }
    assignments.value = next
  } catch {}
}

async function uploadLibrarySound() {
  if (!newSoundFile.value || !newSoundLabel.value.trim()) return
  librarySaving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('label', newSoundLabel.value.trim())
    fd.append('sound', newSoundFile.value)
    const sound = await $fetch('/api/admin/global-config/ui-sounds', { method: 'POST', body: fd })
    soundLibrary.value = [sound, ...soundLibrary.value]
    newSoundFile.value = null
    newSoundLabel.value = ''
    toast.value = { type: 'ok', msg: 'Sound added to library.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.data?.statusMessage || e?.statusMessage || 'Upload failed' }
  } finally {
    librarySaving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function deleteLibrarySound(sound) {
  if (!confirm(`Delete "${sound.label}"?`)) return
  librarySaving.value = true; toast.value = null
  try {
    await $fetch(`/api/admin/global-config/ui-sounds/${sound.id}`, { method: 'DELETE' })
    soundLibrary.value = soundLibrary.value.filter(s => s.id !== sound.id)
    toast.value = { type: 'ok', msg: 'Sound deleted.' }
  } catch (e) {
    console.error(e)
    toast.value = { type: 'error', msg: e?.data?.statusMessage || e?.statusMessage || 'Delete failed' }
  } finally {
    librarySaving.value = false; setTimeout(() => { toast.value = null }, 3500)
  }
}

async function assignSlot(slot, soundId) {
  assignSaving[slot] = true; toast.value = null
  try {
    await $fetch('/api/admin/global-config/nav-sounds', { method: 'POST', body: { slot, soundId } })
    const next = { ...assignments.value }
    if (soundId) next[slot] = soundId
    else delete next[slot]
    assignments.value = next
    toast.value = { type: 'ok', msg: 'Saved.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.data?.statusMessage || e?.statusMessage || 'Save failed' }
  } finally {
    assignSaving[slot] = false; setTimeout(() => { toast.value = null }, 2000)
  }
}

onMounted(async () => {
  await loadLibrary()
  await loadAssignments()
  await loadPresets()
})

// Site Logo state (Homepage tab) — self-contained upload, separate from the big Save below,
// mirroring the Favicon tab's own independent save flow just below this block.
const logoFile = ref(null)
const logoPreviewUrl = ref(null)
const logoCurrentPath = ref('')
const logoSaving = ref(false)
const logoIsCustom = computed(() => !!logoCurrentPath.value)
const logoDisplayPath = computed(() => logoCurrentPath.value || '/images/newlogo.gif')

function onLogoFile(e) {
  const f = e.target.files?.[0] || null
  try { if (logoPreviewUrl.value) { URL.revokeObjectURL(logoPreviewUrl.value); logoPreviewUrl.value = null } } catch (e) {}
  logoFile.value = f
  if (f) logoPreviewUrl.value = URL.createObjectURL(f)
}

async function loadLogoConfig() {
  try {
    const cfg = await $fetch('/api/global-config')
    logoCurrentPath.value = cfg.logoPath || ''
  } catch {}
}

async function saveLogo() {
  if (!logoFile.value) return
  logoSaving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('image', logoFile.value)
    const res = await $fetch('/api/admin/global-config/logo', { method: 'POST', body: fd })
    logoCurrentPath.value = res.logoPath || ''
    try { if (logoPreviewUrl.value) URL.revokeObjectURL(logoPreviewUrl.value) } catch (e) {}
    logoPreviewUrl.value = null
    logoFile.value = null
    toast.value = { type: 'ok', msg: 'Logo updated.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.data?.statusMessage || e?.statusMessage || 'Save failed' }
  } finally {
    logoSaving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function resetLogo() {
  if (!confirm('Reset the logo to the default?')) return
  logoSaving.value = true; toast.value = null
  try {
    await $fetch('/api/admin/global-config/logo', { method: 'DELETE' })
    logoCurrentPath.value = ''
    toast.value = { type: 'ok', msg: 'Logo reset to default.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.data?.statusMessage || e?.statusMessage || 'Reset failed' }
  } finally {
    logoSaving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

// Favicon tab state
const faviconFile = ref(null)
const faviconPreviewUrl = ref(null)
const faviconSourcePath = ref('')
const faviconSaving = ref(false)
const faviconBoxPx = 128 // matches the w-32 h-32 preview box
const cropOverlayStyle = ref({ width: `${faviconBoxPx}px`, height: `${faviconBoxPx}px` })

function onFaviconPreviewLoad(e) {
  const img = e.target
  const nw = img.naturalWidth
  const nh = img.naturalHeight
  if (!nw || !nh) return
  // Replicate object-contain's rendered size within the fixed preview box,
  // then draw the centered square crop boundary sharp will actually keep.
  const scale = Math.min(faviconBoxPx / nw, faviconBoxPx / nh)
  const dispW = nw * scale
  const dispH = nh * scale
  const side = Math.min(dispW, dispH)
  cropOverlayStyle.value = { width: `${side}px`, height: `${side}px` }
}

function onFaviconFile(e) {
  const f = e.target.files?.[0] || null
  try { if (faviconPreviewUrl.value) { URL.revokeObjectURL(faviconPreviewUrl.value); faviconPreviewUrl.value = null } } catch (e) {}
  faviconFile.value = f
  if (f) faviconPreviewUrl.value = URL.createObjectURL(f)
}

async function loadFaviconConfig() {
  try {
    const cfg = await $fetch('/api/admin/favicon')
    faviconSourcePath.value = cfg.faviconSourcePath || ''
  } catch {}
}

async function saveFavicon() {
  if (!faviconFile.value) return
  faviconSaving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('image', faviconFile.value)
    const res = await $fetch('/api/admin/favicon', { method: 'POST', body: fd })
    faviconSourcePath.value = res.faviconSourcePath || ''
    try { if (faviconPreviewUrl.value) URL.revokeObjectURL(faviconPreviewUrl.value) } catch (e) {}
    faviconPreviewUrl.value = null
    faviconFile.value = null
    toast.value = { type: 'ok', msg: 'Favicon updated. It may take a minute to appear everywhere due to browser caching.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.data?.statusMessage || e?.statusMessage || 'Save failed' }
  } finally {
    faviconSaving.value = false; setTimeout(() => { toast.value = null }, 4000)
  }
}

// Release settings state
const releasePercent = ref(75)
const delayHours = ref(12)

function detectPreset(link) {
  if (!link) return ''
  // Treat old /auctions path as the auctions preset
  if (link === '/auctions') return 'auctions'
  for (const [preset, path] of Object.entries(PAGE_LINKS)) {
    if (link === path) return preset
  }
  return 'custom'
}

function onLinkPresetChange(n) {
  const preset = homeImages[n].linkPreset
  if (preset === '' || preset === 'custom') {
    if (preset === '') homeImages[n].link = ''
    // 'custom' keeps whatever is in link
  } else {
    homeImages[n].link = PAGE_LINKS[preset] ?? ''
  }
}

function onBottomSpotlightPresetChange() {
  const preset = bottomSpotlightLinkPreset.value
  if (preset === '') {
    bottomSpotlightLink.value = ''
  } else if (preset !== 'custom') {
    bottomSpotlightLink.value = PAGE_LINKS[preset] ?? ''
  }
  // 'custom' keeps whatever is in bottomSpotlightLink
}

function onFile(key, e) {
  const f = e.target.files?.[0] || null
  try { if (previewUrls.value[key]) { URL.revokeObjectURL(previewUrls.value[key]); previewUrls.value[key] = null } } catch (e) {}
  files.value[key] = f
  if (f) previewUrls.value[key] = URL.createObjectURL(f)
}

function clearPath(key) {
  paths.value[key] = ''
  if (previewUrls.value[key]) { try { URL.revokeObjectURL(previewUrls.value[key]) } catch (e) {} ; previewUrls.value[key] = null }
  files.value[key] = null
}

function onShowcaseFile(e) {
  const f = e.target.files?.[0] || null
  try { if (previewUrls.value.showcase) { URL.revokeObjectURL(previewUrls.value.showcase); previewUrls.value.showcase = null } } catch (e) {}
  showcaseFile.value = f
  if (f) previewUrls.value.showcase = URL.createObjectURL(f)
}

function clearShowcase() {
  showcasePath.value = ''
  if (previewUrls.value.showcase) { try { URL.revokeObjectURL(previewUrls.value.showcase) } catch (e) {} ; previewUrls.value.showcase = null }
  showcaseFile.value = null
}

function clearHomeImage(n) {
  homeImages[n].path = ''
  const key = `homeImage${n}`
  if (previewUrls.value[key]) { try { URL.revokeObjectURL(previewUrls.value[key]) } catch (e) {} ; previewUrls.value[key] = null }
  homeImageFiles[n] = null
}

function onHomeImageFile(n, e) {
  const f = e.target.files?.[0] || null
  const key = `homeImage${n}`
  try { if (previewUrls.value[key]) { URL.revokeObjectURL(previewUrls.value[key]); previewUrls.value[key] = null } } catch (e) {}
  homeImageFiles[n] = f
  if (f) previewUrls.value[key] = URL.createObjectURL(f)
}

function onMiddleSidebarFile(n, e) {
  const f = e.target.files?.[0] || null
  const key = `middleSidebar${n}`
  try { if (previewUrls.value[key]) { URL.revokeObjectURL(previewUrls.value[key]); previewUrls.value[key] = null } } catch (e) {}
  middleSidebarFiles[n] = f
  if (f) previewUrls.value[key] = URL.createObjectURL(f)
}

function clearMiddleSidebar(n) {
  middleSidebarImages[n].path = ''
  const key = `middleSidebar${n}`
  if (previewUrls.value[key]) { try { URL.revokeObjectURL(previewUrls.value[key]) } catch (e) {} ; previewUrls.value[key] = null }
  middleSidebarFiles[n] = null
}

function onNewsFile(e) {
  const f = e.target.files?.[0] || null
  try { if (previewUrls.value.news) { URL.revokeObjectURL(previewUrls.value.news); previewUrls.value.news = null } } catch (e) {}
  newsFile.value = f
  if (f) previewUrls.value.news = URL.createObjectURL(f)
}

function clearNews() {
  newsPath.value = ''
  if (previewUrls.value.news) { try { URL.revokeObjectURL(previewUrls.value.news) } catch (e) {} ; previewUrls.value.news = null }
  newsFile.value = null
}

function onEarnPointsFile(e) {
  const f = e.target.files?.[0] || null
  try { if (previewUrls.value.earnPoints) { URL.revokeObjectURL(previewUrls.value.earnPoints); previewUrls.value.earnPoints = null } } catch (e) {}
  earnPointsFile.value = f
  if (f) previewUrls.value.earnPoints = URL.createObjectURL(f)
}

function clearEarnPoints() {
  earnPointsPath.value = ''
  if (previewUrls.value.earnPoints) { try { URL.revokeObjectURL(previewUrls.value.earnPoints) } catch (e) {} ; previewUrls.value.earnPoints = null }
  earnPointsFile.value = null
}

function onLabelFile(e) {
  const f = e.target.files?.[0] || null
  try { if (previewUrls.value.label) { URL.revokeObjectURL(previewUrls.value.label); previewUrls.value.label = null } } catch (e) {}
  labelFile.value = f
  if (f) previewUrls.value.label = URL.createObjectURL(f)
}

function clearLabel() {
  labelPath.value = ''
  if (previewUrls.value.label) { try { URL.revokeObjectURL(previewUrls.value.label) } catch (e) {} ; previewUrls.value.label = null }
  labelFile.value = null
}

function onMiddleSidebarPresetChange(n) {
  const preset = middleSidebarImages[n].linkPreset
  if (preset === '') {
    middleSidebarImages[n].link = ''
  } else if (preset !== 'custom') {
    middleSidebarImages[n].link = PAGE_LINKS[preset] ?? ''
  }
}

onBeforeUnmount(() => {
  for (const k of Object.keys(previewUrls.value)) {
    const u = previewUrls.value[k]
    if (u) { try { URL.revokeObjectURL(u) } catch (e) {} }
  }
  if (faviconPreviewUrl.value) { try { URL.revokeObjectURL(faviconPreviewUrl.value) } catch (e) {} }
  if (logoPreviewUrl.value) { try { URL.revokeObjectURL(logoPreviewUrl.value) } catch (e) {} }
})

async function loadConfig() {
  const cfg = await $fetch('/api/admin/homepage')
  paths.value.topLeft     = cfg.topLeftImagePath     || ''
  paths.value.bottomLeft  = cfg.bottomLeftImagePath  || ''
  paths.value.topRight    = cfg.topRightImagePath    || ''
  paths.value.bottomRight = cfg.bottomRightImagePath || ''
  showcasePath.value      = cfg.showcaseImagePath    || ''
  showcasePosterPath.value = cfg.showcasePosterPath  || ''

  for (let n = 1; n <= 4; n++) {
    homeImages[n].path = cfg[`homeImage${n}Path`] || ''
    const rawLink = cfg[`homeImage${n}Link`] || ''
    homeImages[n].link = rawLink
    homeImages[n].linkPreset = detectPreset(rawLink)
  }

  const rawBottomLink = cfg.bottomRightLink || ''
  bottomSpotlightLink.value = rawBottomLink
  bottomSpotlightLinkPreset.value = detectPreset(rawBottomLink)

  for (let n = 1; n <= 3; n++) {
    middleSidebarImages[n].path = cfg[`middleSidebar${n}ImagePath`] || ''
    const rawLink = cfg[`middleSidebar${n}Link`] || ''
    middleSidebarImages[n].link = rawLink
    middleSidebarImages[n].linkPreset = detectPreset(rawLink)
  }

  newsPath.value = cfg.newsImagePath || ''
  earnPointsPath.value = cfg.earnPointsImagePath || ''
  labelPath.value = cfg.labelImagePath || ''
}

async function saveAll() {
  saving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('topLeftPath',     paths.value.topLeft     || '')
    fd.append('bottomLeftPath',  paths.value.bottomLeft  || '')
    fd.append('topRightPath',    paths.value.topRight    || '')
    fd.append('bottomRightPath', paths.value.bottomRight || '')
    if (files.value.topLeft)     fd.append('topLeft',     files.value.topLeft)
    if (files.value.bottomLeft)  fd.append('bottomLeft',  files.value.bottomLeft)
    if (files.value.topRight)    fd.append('topRight',    files.value.topRight)
    if (files.value.bottomRight) fd.append('bottomRight', files.value.bottomRight)

    const res = await $fetch('/api/admin/homepage', { method: 'POST', body: fd })
    paths.value.topLeft     = res.topLeftImagePath     || ''
    paths.value.bottomLeft  = res.bottomLeftImagePath  || ''
    paths.value.topRight    = res.topRightImagePath    || ''
    paths.value.bottomRight = res.bottomRightImagePath || ''
    files.value = { topLeft:null, bottomLeft:null, topRight:null, bottomRight:null }
    toast.value = { type: 'ok', msg: 'Homepage images saved.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.statusMessage || 'Save failed' }
  } finally {
    saving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function saveShowcase() {
  saving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('showcasePath', showcasePath.value || '')
    if (showcaseFile.value) fd.append('showcase', showcaseFile.value)

    const res = await $fetch('/api/admin/homepage', { method: 'POST', body: fd })
    showcasePath.value = res.showcaseImagePath || ''
    showcaseFile.value = null
    toast.value = { type: 'ok', msg: 'Showcase image saved.' }
    await loadConfig()
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.statusMessage || 'Save failed' }
  } finally {
    saving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function saveHomeImages() {
  saving.value = true; toast.value = null
  try {
    const fd = new FormData()
    for (let n = 1; n <= 4; n++) {
      fd.append(`homeImage${n}Path`, homeImages[n].path || '')
      fd.append(`homeImage${n}Link`, homeImages[n].link || '')
      if (homeImageFiles[n]) fd.append(`homeImage${n}`, homeImageFiles[n])
    }
    const res = await $fetch('/api/admin/homepage', { method: 'POST', body: fd })
    for (let n = 1; n <= 4; n++) {
      homeImages[n].path = res[`homeImage${n}Path`] || ''
      homeImageFiles[n] = null
    }
    toast.value = { type: 'ok', msg: 'Home images saved.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.statusMessage || 'Save failed' }
  } finally {
    saving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function saveSidebar() {
  saving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('bottomRightPath', paths.value.bottomRight || '')
    fd.append('bottomRightLink', bottomSpotlightLink.value || '')
    if (files.value.bottomRight) fd.append('bottomRight', files.value.bottomRight)

    for (let n = 1; n <= 3; n++) {
      fd.append(`middleSidebar${n}Path`, middleSidebarImages[n].path || '')
      fd.append(`middleSidebar${n}Link`, middleSidebarImages[n].link || '')
      if (middleSidebarFiles[n]) fd.append(`middleSidebar${n}`, middleSidebarFiles[n])
    }

    const res = await $fetch('/api/admin/homepage', { method: 'POST', body: fd })
    paths.value.bottomRight = res.bottomRightImagePath || ''
    bottomSpotlightLink.value = res.bottomRightLink || ''
    bottomSpotlightLinkPreset.value = detectPreset(bottomSpotlightLink.value)
    files.value.bottomRight = null

    for (let n = 1; n <= 3; n++) {
      middleSidebarImages[n].path = res[`middleSidebar${n}ImagePath`] || ''
      middleSidebarFiles[n] = null
    }

    toast.value = { type: 'ok', msg: 'Sidebar saved.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.statusMessage || 'Save failed' }
  } finally {
    saving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

async function saveOther() {
  saving.value = true; toast.value = null
  try {
    const fd = new FormData()
    fd.append('newsPath', newsPath.value || '')
    if (newsFile.value) fd.append('news', newsFile.value)
    fd.append('earnPointsPath', earnPointsPath.value || '')
    if (earnPointsFile.value) fd.append('earnPoints', earnPointsFile.value)
    fd.append('labelPath', labelPath.value || '')
    if (labelFile.value) fd.append('label', labelFile.value)
    const res = await $fetch('/api/admin/homepage', { method: 'POST', body: fd })
    newsPath.value = res.newsImagePath || ''
    newsFile.value = null
    earnPointsPath.value = res.earnPointsImagePath || ''
    earnPointsFile.value = null
    labelPath.value = res.labelImagePath || ''
    labelFile.value = null
    toast.value = { type: 'ok', msg: 'Images saved.' }
  } catch (e) {
    console.error(e); toast.value = { type: 'error', msg: e?.statusMessage || 'Save failed' }
  } finally {
    saving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

onMounted(loadConfig)
onMounted(loadFaviconConfig)
onMounted(loadLogoConfig)

onMounted(async () => {
  try {
    const res = await $fetch('/api/admin/release-settings')
    releasePercent.value = Number(res.initialReleasePercent ?? 75)
    delayHours.value = Number(res.finalReleaseDelayHours ?? 12)
  } catch {}
})

async function saveReleaseSettings() {
  saving.value = true; toast.value = null
  try {
    const res = await $fetch('/api/admin/release-settings', {
      method: 'POST',
      body: {
        initialReleasePercent: Number(releasePercent.value),
        finalReleaseDelayHours: Number(delayHours.value)
      }
    })
    releasePercent.value = Number(res.initialReleasePercent)
    delayHours.value = Number(res.finalReleaseDelayHours)
    toast.value = { type: 'ok', msg: 'Release settings saved.' }
  } catch (e) {
    console.error(e)
    toast.value = { type: 'error', msg: e?.statusMessage || 'Failed to save release settings' }
  } finally {
    saving.value = false; setTimeout(() => { toast.value = null }, 2500)
  }
}

</script>

<style scoped>
.btn-primary{ background-color:#6366F1; color:#fff; padding:.5rem 1.25rem; border-radius:.375rem }
.btn-primary:disabled{ opacity:.5 }

@media (max-width: 767px) {
  .aspect-video {
    aspect-ratio: unset;
    min-height: 80px;
  }
}
</style>

