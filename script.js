document.addEventListener('DOMContentLoaded', () => {
    // --- State Management ---
    const defaultSong = {
        id: Date.now(),
        title: '새 찬양',
        lyrics: [],
        background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
        fontSize: 4,
        verseIndex: 0
    };

    let songs = [{ ...defaultSong }];
    let currentSongId = songs[0].id; // The song currently being EDITED/CONTROLLED

    // Broadcast Channel for Projector
    const projectorChannel = new BroadcastChannel('worship_presentation_channel');

    // Listen for navigation commands from projector window
    projectorChannel.onmessage = (event) => {
        const { type } = event.data;
        if (type === 'NEXT_SLIDE') {
            goToNextSlide();
        } else if (type === 'PREV_SLIDE') {
            goToPrevSlide();
        } else if (type === 'PROJECTOR_HELLO') {
            // Sync Logic: Restart local video and force restart remote video
            if (els.looper) els.looper.restart();
            broadcastSlide(true);
        }
    };

    // --- Seamless Looper Class ---
    class SeamlessLooper {
        constructor(v1, v2) {
            this.v1 = v1;
            this.v2 = v2;
            this.active = v1;
            this.inactive = v2;
            this.src = '';
            this.rafId = null;
            this.timerId = null;
            this.isPreparing = false;
        }

        setSrc(src) {
            if (this.src === src) return;
            this.src = src;
            this.v1.src = src;
            this.v2.src = src;
            this.v1.load();
            this.v2.load();

            // Reset state
            this.active = this.v1;
            this.inactive = this.v2;
            this.active.currentTime = 0;
            this.isPreparing = false;
        }

        restart() {
            this.active.currentTime = 0;
            if (this.active.paused) {
                this.active.play().catch(e => { });
            }
            this.startLoopCheck();
        }

        play() {
            // Ensure both are part of layout
            this.v1.style.display = 'block';
            this.v2.style.display = 'block';

            // Set Initial Visibility
            this.active.style.opacity = '1';
            this.active.style.zIndex = '1';

            this.inactive.style.opacity = '0'; // Hide inactive
            this.inactive.style.zIndex = '0';
            this.inactive.pause(); // Ensure inactive is paused initially

            if (this.active.paused) {
                this.active.play().catch(e => { });
            }
            this.startLoopCheck();
        }

        stop() {
            this.v1.pause();
            this.v2.pause();
            this.v1.style.display = 'none';
            this.v2.style.display = 'none';
            cancelAnimationFrame(this.rafId);
            clearTimeout(this.timerId);
        }

        startLoopCheck() {
            cancelAnimationFrame(this.rafId);
            clearTimeout(this.timerId);

            const loop = () => {
                if (!this.active.paused && this.active.duration) {
                    const timeLeft = this.active.duration - this.active.currentTime;

                    // Optimization: Low frequency check if far from end (> 2s left)
                    if (timeLeft > 2.0) {
                        this.timerId = setTimeout(() => {
                            this.rafId = requestAnimationFrame(loop);
                        }, 1000);
                        return;
                    }

                    // Phase 1: Pre-roll (0.5s before end)
                    if (timeLeft < 0.5 && !this.isPreparing) {
                        this.inactive.currentTime = 0;
                        this.inactive.play().catch(e => { });
                        this.isPreparing = true;
                    }

                    // Phase 2: Swap (0.1s before end)
                    if (timeLeft < 0.1) {
                        this.swap();
                        // Pause check loop briefly to allow swap to settle
                        this.timerId = setTimeout(() => {
                            this.rafId = requestAnimationFrame(loop);
                        }, 1000);
                        return;
                    }
                }
                this.rafId = requestAnimationFrame(loop);
            };
            this.rafId = requestAnimationFrame(loop);
        }

        swap() {
            // Swap References
            const temp = this.active;
            this.active = this.inactive;
            this.inactive = temp;

            // Swap Visibility (Instant Cut)
            this.active.style.zIndex = '1';
            this.active.style.opacity = '1';

            this.inactive.style.zIndex = '0';
            this.inactive.style.opacity = '0';

            this.isPreparing = false;

            // Stop the old video after a short delay (to ensure overlap)
            setTimeout(() => {
                this.inactive.pause();
            }, 500);
        }
    }

    // --- DOM Elements ---
    const els = {
        lyricsInput: document.getElementById('lyricsInput'),
        fontSizeSlider: document.getElementById('fontSizeSlider'),
        fontSizeDisplay: document.getElementById('fontSizeDisplay'),
        bgOptions: document.querySelectorAll('.bg-option:not(.add-img-btn):not(.custom-color-btn)'),
        bgUpload: document.getElementById('bgUpload'),
        bgVideoUpload: document.getElementById('bgVideoUpload'),
        bgDimSlider: document.getElementById('bgDimSlider'),
        bgDimDisplay: document.getElementById('bgDimDisplay'),
        // Live Preview Elements
        liveBgVideo1: document.getElementById('liveBgVideo1'),
        liveBgVideo2: document.getElementById('liveBgVideo2'),
        looper: null, // Initialized below

        liveBgOverlay: document.getElementById('liveBgOverlay'),
        liveSlideContent: document.getElementById('liveSlideContent'),
        // New Color Picker Elements
        realColorInput: document.getElementById('realColorInput'),
        customColorBtn: document.querySelector('.custom-color-btn'),

        // Buttons
        openProjectorBtn: document.getElementById('openProjectorBtn'),
        fullscreenBtn: document.getElementById('fullscreenBtn'),
        prevSlideBtn: document.getElementById('prevSlide'),
        nextSlideBtn: document.getElementById('nextSlide'),

        // Previews
        livePreviewStage: document.getElementById('livePreviewStage'),
        liveSlideContent: document.getElementById('liveSlideContent'),
        nextPreviewStage: document.getElementById('nextPreviewStage'),
        nextSlideContent: document.getElementById('nextSlideContent'),
        slideThumbnails: document.getElementById('slideThumbnails'),

        // Info
        currentSongTitleDisplay: document.getElementById('currentSongTitle'),
        currentSongOrderDisplay: document.getElementById('currentSongOrder'),

        // Sidebar Lists & Drag
        songList: document.getElementById('songList'),
        addSongBtn: document.getElementById('addSongBtn'),
        saveSongBtn: document.getElementById('saveSongBtn'),
        loadSongBtn: document.getElementById('loadSongBtn'),

        // Saved Songs Modal
        savedSongsModal: document.getElementById('savedSongsModal'),
        savedSongsList: document.getElementById('savedSongsList'),
        closeSavedSongsModal: document.getElementById('closeSavedSongsModal'),

        // Other
        ocrDropZone: document.getElementById('ocrDropZone'),
        ocrUpload: document.getElementById('ocrUpload'),
        fetchYoutubeBtn: document.getElementById('fetchYoutubeBtn'),
        youtubeUrl: document.getElementById('youtubeUrl'),
        recommendBtn: document.getElementById('recommendBtn'),
        recommendModal: document.getElementById('recommendModal'),
        closeModal: document.getElementById('closeModal'),
        themeBtns: document.querySelectorAll('.theme-btn'),
        loadingOverlay: document.getElementById('loadingOverlay'),
        loadingText: document.getElementById('loadingText'),
    };

    // Init Looper for Live Preview
    if (els.liveBgVideo1 && els.liveBgVideo2) {
        els.looper = new SeamlessLooper(els.liveBgVideo1, els.liveBgVideo2);
    }

    // --- SortableJS Initialization (Drag and Drop) ---
    new Sortable(els.songList, {
        animation: 150,
        ghostClass: 'sortable-ghost',
        onEnd: function (evt) {
            // Reorder 'songs' array based on new index
            const item = songs.splice(evt.oldIndex, 1)[0];
            songs.splice(evt.newIndex, 0, item);

            // Re-render handled by Sortable visually, but internal state needs sync
            // We should ensure 'currentSongId' is still valid etc.
            renderSongList(); // Re-render to ensure clean DOM state matched with data
            updatePreviews(); // Order changed, so Next Slide might be different
        }
    });

    // --- Logic ---

    function getCurrentSongIndex() {
        return songs.findIndex(s => s.id === currentSongId);
    }

    function getCurrentSong() {
        return songs.find(s => s.id === currentSongId) || songs[0];
    }

    function saveCurrentState() {
        const song = getCurrentSong();
        if (!song) return;

        const rawText = els.lyricsInput.value;
        const firstLine = rawText.split('\n')[0].trim();
        song.title = firstLine || '제목 없는 찬양';
        song.lyrics = parseLyrics(rawText);

        renderSongList();
        updatePreviews();
        broadcastSlide();
    }

    function parseLyrics(text) {
        return text.split(/\n\s*\n/).filter(chunk => chunk.trim() !== '');
    }

    function switchSong(id) {
        currentSongId = id;
        const song = getCurrentSong();

        // UI Updates for Editor
        els.lyricsInput.value = song.lyrics.join('\n\n');
        els.fontSizeSlider.value = song.fontSize;
        els.fontSizeDisplay.textContent = `${song.fontSize}vw`;

        // Background update in Editor Options
        els.bgOptions.forEach(opt => {
            if (opt.dataset.val === song.background) opt.classList.add('active');
            else opt.classList.remove('active');
        });

        renderSongList();
        updatePreviews();
        broadcastSlide(); // Immediately show this song on projector? Usually yes.
    }

    function addSong() {
        const newSong = {
            ...defaultSong,
            id: Date.now(),
            background: '#000000', // Reset background for new song
            backgroundType: 'color',
            backgroundThumbnail: ''
        };
        songs.push(newSong);
        switchSong(newSong.id);
    }

    function deleteSong(id, e) {
        e.stopPropagation();
        if (songs.length <= 1) return alert("최소 한 곡은 있어야 합니다.");
        if (confirm("삭제하시겠습니까?")) {
            songs = songs.filter(s => s.id !== id);

            if (currentSongId === id) {
                switchSong(songs[0].id);
            } else {
                renderSongList();
            }
        }
    }

    function renderSongList() {
        els.songList.innerHTML = '';
        songs.forEach((song, index) => {
            const div = document.createElement('div');
            div.className = `song-item ${song.id === currentSongId ? 'active' : ''}`;
            div.innerHTML = `
                <span>${index + 1}. ${song.title}</span>
                <button class="delete-song"><i class="ph ph-trash"></i></button>
            `;
            // Note: SortableJS needs elements to be direct children
            div.onclick = () => switchSong(song.id);
            div.querySelector('.delete-song').onclick = (e) => deleteSong(song.id, e);
            els.songList.appendChild(div);
        });

        const curIdx = getCurrentSongIndex();
        els.currentSongTitleDisplay.textContent = getCurrentSong().title;
        els.currentSongOrderDisplay.textContent = `${curIdx + 1}/${songs.length}`;
    }

    // --- Dual Preview Logic ---

    function getSlideHtml(song, index) {
        if (!song.lyrics || song.lyrics.length === 0) return '<span class="placeholder-text">가사 없음</span>';
        if (index >= song.lyrics.length) return ''; // Should not happen usually

        const lines = song.lyrics[index].split('\n');
        return lines.map(line => `<p>${line}</p>`).join('');
    }

    function updateStageStyle(stageElement, song) {
        if (!song) return;

        // --- 1. Determine Content Source ---
        // Live Preview should use the VIDEO if available.
        // Thumbnails & Next Preview should use the THUMBNAIL image if available.
        const isLivePreview = stageElement.id === 'livePreviewStage';

        let shouldPlayVideo = isLivePreview && song.backgroundType === 'video';

        // Select Background Source
        let bgSrc = song.background;
        if (song.backgroundType === 'video' && !shouldPlayVideo) {
            // Force use thumbnail for non-live stages (Thumbnails, Next Preview)
            bgSrc = song.backgroundThumbnail || '#333'; // Fallback
        }

        let opacityVal = song.dimOpacity !== undefined ? song.dimOpacity : (song.backgroundDim ? 50 : 0);
        const opacity = opacityVal / 100;

        // Elements (Live Preview specific)
        const overlayEl = isLivePreview ? els.liveBgOverlay : null;

        // --- 2. Apply Style ---

        if (shouldPlayVideo && isLivePreview && els.looper) {
            // [VIDEO MODE - Live Only - Seamless]
            els.looper.setSrc(bgSrc);
            els.looper.play();

            // Use dedicated overlay for dimming
            if (overlayEl) overlayEl.style.backgroundColor = `rgba(0,0,0,${opacity})`;

            stageElement.style.background = 'black';
            stageElement.style.backgroundImage = 'none';
        } else {
            // [IMAGE / COLOR MODE]
            // Applies to Thumbnails, Next Preview, and Image Backgrounds

            // Stop Looper if needed
            if (isLivePreview && els.looper) {
                els.looper.stop();
                if (overlayEl) overlayEl.style.backgroundColor = 'transparent';
            }

            // Check if it's an image-like source
            const isImage = (typeof bgSrc === 'string') && (bgSrc.startsWith('data:') || bgSrc.startsWith('blob:') || bgSrc.startsWith('url('));

            if (isImage) {
                const urlValue = bgSrc.startsWith('url(') ? bgSrc : `url(${bgSrc})`;

                // Apply Dimming using CSS Gradient (Works for thumbnails too!)
                if (opacity > 0) {
                    stageElement.style.backgroundImage = `linear-gradient(rgba(0,0,0,${opacity}), rgba(0,0,0,${opacity})), ${urlValue}`;
                    stageElement.style.backgroundSize = 'cover, cover';
                    stageElement.style.backgroundRepeat = 'no-repeat, no-repeat';
                } else {
                    stageElement.style.backgroundImage = urlValue;
                    stageElement.style.backgroundSize = 'cover';
                    stageElement.style.backgroundRepeat = 'no-repeat';
                }
                stageElement.style.backgroundPosition = 'center';
                stageElement.style.backgroundColor = 'transparent';
            } else {
                // Solid Color / Gradient
                stageElement.style.background = bgSrc;
            }
        }
    }

    function updatePreviews() {
        const song = getCurrentSong();
        const curIdx = getCurrentSongIndex();

        // Sync UI state with data
        if (song) {
            let opacityVal = song.dimOpacity !== undefined ? song.dimOpacity : (song.backgroundDim ? 50 : 0);
            if (els.bgDimSlider) els.bgDimSlider.value = opacityVal;
            if (els.bgDimDisplay) els.bgDimDisplay.textContent = `${opacityVal}%`;
        }

        // 1. Live Preview
        updateStageStyle(els.livePreviewStage, song);
        const liveHtml = getSlideHtml(song, song.verseIndex);
        els.liveSlideContent.innerHTML = liveHtml;

        // Check if in fullscreen mode
        const isFullscreen = document.fullscreenElement || document.webkitFullscreenElement;

        // Calculate font size based on container or fullscreen
        let fontSize;
        if (isFullscreen) {
            fontSize = `${song.fontSize}vw`;
        } else {
            // Scale font proportionally to container width vs viewport
            // Use multiplier of 1.0 to match fullscreen proportions exactly
            const containerScale = els.livePreviewStage.offsetWidth / window.innerWidth;
            const scaledSize = song.fontSize * containerScale;
            fontSize = `${Math.max(0.5, scaledSize)}vw`;
        }

        Array.from(els.liveSlideContent.querySelectorAll('p')).forEach(p => {
            p.style.fontSize = fontSize;
        });

        // 2. Next Preview Logic
        let nextSong = song;
        let nextVerseIndex = song.verseIndex + 1;

        if (nextVerseIndex >= song.lyrics.length) {
            if (curIdx < songs.length - 1) {
                nextSong = songs[curIdx + 1];
                nextVerseIndex = 0;
            } else {
                nextSong = null;
            }
        }

        if (nextSong) {
            updateStageStyle(els.nextPreviewStage, nextSong);
            const nextHtml = getSlideHtml(nextSong, nextVerseIndex);
            els.nextSlideContent.innerHTML = nextHtml;
            // Next preview - scale based on its container width
            const nextContainerScale = els.nextPreviewStage.offsetWidth / window.innerWidth;
            const nextScaledSize = nextSong.fontSize * nextContainerScale;
            Array.from(els.nextSlideContent.querySelectorAll('p')).forEach(p => p.style.fontSize = `${Math.max(0.3, nextScaledSize)}vw`);
        } else {
            els.nextPreviewStage.style.background = '#000';
            els.nextSlideContent.innerHTML = '<span class="placeholder-text">END</span>';
        }

        // 3. Update Slide Thumbnails
        renderSlideThumbnails();
    }

    function renderSlideThumbnails() {
        // Check if any songs have lyrics
        const hasAnyLyrics = songs.some(s => s.lyrics && s.lyrics.length > 0);
        if (!hasAnyLyrics) {
            els.slideThumbnails.innerHTML = '<span style="color:#666;font-size:0.8rem;padding:1rem;">가사를 입력하면 슬라이드가 표시됩니다</span>';
            return;
        }

        const currentSong = getCurrentSong();
        els.slideThumbnails.innerHTML = '';

        // Iterate through ALL songs
        songs.forEach((song, songIdx) => {
            // Add song divider if not first song
            if (songIdx > 0) {
                const divider = document.createElement('div');
                divider.className = 'slide-thumb-divider';
                divider.innerHTML = '<span>|</span>';
                els.slideThumbnails.appendChild(divider);
            }

            // Add each slide of this song
            song.lyrics.forEach((verse, verseIdx) => {
                const thumb = document.createElement('div');
                const isActive = song.id === currentSong.id && verseIdx === song.verseIndex;
                thumb.className = `slide-thumb ${isActive ? 'active' : ''} ${song.id === currentSong.id ? 'current-song' : 'other-song'}`;

                // Set background safely
                // Set background safely with Dimming & Video Thumbnail support
                let bgSrc = song.background || '#333';
                if (song.backgroundType === 'video') {
                    bgSrc = song.backgroundThumbnail || '#000';
                }

                let opacityVal = song.dimOpacity !== undefined ? song.dimOpacity : (song.backgroundDim ? 50 : 0);
                const opacity = opacityVal / 100;

                const isImage = (typeof bgSrc === 'string') && (bgSrc.startsWith('data:') || bgSrc.startsWith('blob:') || bgSrc.startsWith('url('));

                if (isImage) {
                    const urlValue = bgSrc.startsWith('url(') ? bgSrc : `url(${bgSrc})`;
                    if (opacity > 0) {
                        thumb.style.backgroundImage = `linear-gradient(rgba(0,0,0,${opacity}), rgba(0,0,0,${opacity})), ${urlValue}`;
                        thumb.style.backgroundSize = 'cover, cover';
                        thumb.style.backgroundRepeat = 'no-repeat, no-repeat';
                    } else {
                        thumb.style.backgroundImage = urlValue;
                        thumb.style.backgroundSize = 'cover';
                        thumb.style.backgroundRepeat = 'no-repeat';
                    }
                    thumb.style.backgroundPosition = 'center';
                } else {
                    thumb.style.background = bgSrc;
                }

                thumb.dataset.songId = song.id;
                thumb.dataset.verseIndex = verseIdx;

                const number = document.createElement('span');
                number.className = 'slide-thumb-number';
                number.textContent = `${songIdx + 1}-${verseIdx + 1}`;

                const text = document.createElement('div');
                text.className = 'slide-thumb-text';

                // Use textContent for exact newline matching with white-space: pre-wrap
                // Join with newline to preserve structure
                const lines = verse.split('\n').join('\n');
                text.textContent = lines;

                // Scale font size strictly proportionally
                // Same formula as preview: song.fontSize * (elementWidth / windowWidth)
                const thumbScale = 180 / window.innerWidth;
                const thumbFontSize = song.fontSize * thumbScale;
                text.style.fontSize = `${Math.max(0.2, thumbFontSize)}vw`;

                thumb.appendChild(number);
                thumb.appendChild(text);
                thumb.addEventListener('click', () => goToSlideGlobal(song.id, verseIdx));
                els.slideThumbnails.appendChild(thumb);
            });
        });

        // Scroll to center the active thumbnail after a brief delay
        setTimeout(scrollToActiveThumb, 50);
    }

    function scrollToActiveThumb() {
        const activeThumb = els.slideThumbnails.querySelector('.slide-thumb.active');
        if (activeThumb) {
            const container = els.slideThumbnails;
            // Calculate position to center the active thumb
            const containerRect = container.getBoundingClientRect();
            const thumbRect = activeThumb.getBoundingClientRect();
            const currentScroll = container.scrollLeft;

            // Calculate where thumb currently is relative to container
            const thumbCenterInContainer = (thumbRect.left - containerRect.left) + (thumbRect.width / 2);
            const containerCenter = containerRect.width / 2;

            // How much to scroll to center it
            const scrollOffset = thumbCenterInContainer - containerCenter;
            const newScrollPos = currentScroll + scrollOffset;

            container.scrollTo({ left: newScrollPos, behavior: 'smooth' });
        }
    }

    // Mouse wheel horizontal scroll for thumbnails
    els.slideThumbnails.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
            e.preventDefault();
            els.slideThumbnails.scrollLeft += e.deltaY;
        }
    }, { passive: false });

    function goToSlideGlobal(songId, verseIdx) {
        const song = songs.find(s => s.id === songId);
        if (song && verseIdx >= 0 && verseIdx < song.lyrics.length) {
            // Switch to that song if different
            if (songId !== currentSongId) {
                currentSongId = songId;
                // Update editor UI
                els.lyricsInput.value = song.lyrics.join('\n\n');
                els.fontSizeSlider.value = song.fontSize;
                els.fontSizeDisplay.textContent = `${song.fontSize}vw`;
                renderSongList();
            }
            song.verseIndex = verseIdx;
            updatePreviews();
            broadcastSlide();
        }
    }

    function goToSlide(idx) {
        const song = getCurrentSong();
        if (idx >= 0 && idx < song.lyrics.length) {
            song.verseIndex = idx;
            updatePreviews();
            broadcastSlide();
        }
    }

    function broadcastSlide(forceReset = false) {
        const song = getCurrentSong();
        const bg = song.background || '';

        let opacityVal = song.dimOpacity !== undefined ? song.dimOpacity : (song.backgroundDim ? 50 : 0);
        const opacity = opacityVal / 100;

        const isVideo = song.backgroundType === 'video' || (typeof bg === 'string' && bg.startsWith('data:video'));

        let finalBg = bg;
        let isImageFlag = false;

        if (!isVideo) {
            const isDataUrl = typeof bg === 'string' && bg.startsWith('data:');
            const isUrlWrapper = typeof bg === 'string' && bg.startsWith('url(');

            if (isDataUrl || isUrlWrapper) {
                const urlValue = isDataUrl ? `url(${bg})` : bg;

                if (opacity > 0) {
                    // Send fully reliable shorthand syntax for IMAGES
                    finalBg = `linear-gradient(rgba(0, 0, 0, ${opacity}), rgba(0, 0, 0, ${opacity})) center/cover no-repeat, ${urlValue} center/cover no-repeat`;
                    isImageFlag = false;
                } else {
                    // Standard image logic
                    if (isDataUrl) {
                        finalBg = bg;
                        isImageFlag = true;
                    } else {
                        finalBg = bg;
                        isImageFlag = false;
                    }
                }
            } else {
                isImageFlag = false;
            }
        }

        const payload = {
            type: 'UPDATE_SLIDE',
            data: {
                html: getSlideHtml(song, song.verseIndex),
                background: finalBg,
                fontSize: song.fontSize,
                isImage: isImageFlag,
                isVideo: isVideo,
                opacity: opacity,
                forceReset: forceReset
            }
        };
        projectorChannel.postMessage(payload);
    }

    function goToNextSlide() {
        const song = getCurrentSong();
        const curIdx = getCurrentSongIndex();

        if (song.verseIndex < song.lyrics.length - 1) {
            // Normal Next Verse
            song.verseIndex++;
            updatePreviews();
            broadcastSlide();
        } else {
            // End of Song -> Go to Next Song (Start)
            if (curIdx < songs.length - 1) {
                const nextSong = songs[curIdx + 1];
                // Use goToSlideGlobal to ensure proper state switch and index 0
                goToSlideGlobal(nextSong.id, 0);
            }
        }
    }

    function goToPrevSlide() {
        const song = getCurrentSong();
        const curIdx = getCurrentSongIndex();

        if (song.verseIndex > 0) {
            // Normal Prev Verse
            song.verseIndex--;
            updatePreviews();
            broadcastSlide();
        } else {
            // Start of Song -> Go to Prev Song (End)
            // Restore "jump to last slide of prev song" to simulate continuous backward navigation
            if (curIdx > 0) {
                const prevSong = songs[curIdx - 1];
                const lastIdx = Math.max(0, prevSong.lyrics.length - 1);
                goToSlideGlobal(prevSong.id, lastIdx);
            }
        }
    }

    // --- Action Handlers ---

    els.openProjectorBtn.addEventListener('click', () => {
        const width = 1000;
        const height = 600;
        const left = (window.screen.width - width) / 2;
        const top = (window.screen.height - height) / 2;

        window.open('projector.html', 'WorshipFlowProjector', `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no`);

        // Re-broadcast after short delay to ensure window loaded
        setTimeout(broadcastSlide, 1000);
    });

    // Fullscreen on current screen - target the live preview stage
    els.fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            els.livePreviewStage.requestFullscreen().catch(err => {
                console.error('Fullscreen error:', err);
                // Fallback to document fullscreen
                document.documentElement.requestFullscreen();
            });
        } else {
            document.exitFullscreen();
        }
    });

    // Handle fullscreen change - adjust font sizes
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    function handleFullscreenChange() {
        const song = getCurrentSong();
        const paragraphs = els.liveSlideContent.querySelectorAll('p');

        if (document.fullscreenElement) {
            // In fullscreen - use full font size
            paragraphs.forEach(p => {
                p.style.fontSize = `${song.fontSize}vw`;
            });
        } else {
            // Exit fullscreen - use preview scaled size
            const previewFontSize = song.fontSize * 0.45;
            paragraphs.forEach(p => {
                p.style.fontSize = `${previewFontSize}vw`;
            });
        }
    }

    els.prevSlideBtn.addEventListener('click', goToPrevSlide);
    els.nextSlideBtn.addEventListener('click', goToNextSlide);

    // Keyboard Control
    document.addEventListener('keydown', (e) => {
        if (['TEXTAREA', 'INPUT'].includes(e.target.tagName)) return;

        if (e.key === 'ArrowRight' || e.key === ' ') {
            e.preventDefault();
            goToNextSlide();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            goToPrevSlide();
        }
    });

    // Update previews on window resize for responsive font sizing
    window.addEventListener('resize', () => {
        updatePreviews();
    });

    // Inputs & Style
    els.lyricsInput.addEventListener('input', saveCurrentState);
    els.fontSizeSlider.addEventListener('input', (e) => {
        getCurrentSong().fontSize = e.target.value;
        els.fontSizeDisplay.textContent = `${e.target.value}vw`;
        updatePreviews();
        broadcastSlide();
    });

    els.bgOptions.forEach(opt => {
        opt.addEventListener('click', () => {
            const val = opt.dataset.val;
            if (!val) return; // Ignore clicks on custom picker or other elements without value

            getCurrentSong().background = val;
            // Update UI active state
            els.bgOptions.forEach(o => o.classList.remove('active'));
            opt.classList.add('active');

            updateStageStyle(els.livePreviewStage, getCurrentSong());
            updatePreviews();
            broadcastSlide();
        });
    });

    els.bgUpload.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (event) => {
                const song = getCurrentSong();
                if (song) {
                    song.background = event.target.result;
                    song.backgroundType = 'image'; // Explicitly set type
                    // Auto-apply current dim slider setting if available, or keep existing
                    if (els.bgDimSlider) {
                        song.dimOpacity = parseInt(els.bgDimSlider.value, 10);
                    }
                    updatePreviews();
                    broadcastSlide();
                    saveCurrentState();
                }
            };
            reader.readAsDataURL(file);
        }
    });

    // Helper: Extract video thumbnail
    function generateVideoThumbnail(file) {
        return new Promise((resolve) => {
            const video = document.createElement('video');
            // Separate object URL management
            const objUrl = URL.createObjectURL(file);

            video.preload = 'metadata';
            video.muted = true;
            video.playsInline = true;
            video.src = objUrl;

            // Helper to clean up
            const cleanup = () => {
                try {
                    video.pause();
                    video.src = '';
                    video.load();
                    URL.revokeObjectURL(objUrl);
                } catch (e) { }
            };

            video.onloadedmetadata = () => {
                // User requested first frame. We seek to 0.1s just to be safe and trigger seeked event.
                video.currentTime = 0.1;
                // If we want exact 0, we can use 0, but 0.1 avoids some black frame issues if video starts with black.
                // User said "first screen", so 0.0 or 0.1 is fine. Let's use 0.1 for safety.
            };

            video.onseeked = () => {
                // Attempt to play briefly to ensure frame render (engine warmup)
                const playPromise = video.play();

                const capture = () => {
                    try {
                        // Double check dimensions
                        if (video.videoWidth === 0 || video.videoHeight === 0) throw new Error("Size 0");

                        const canvas = document.createElement('canvas');
                        canvas.width = 480;
                        canvas.height = 270;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
                        resolve(dataUrl);
                    } catch (e) {
                        // console.error("Capture failed", e);
                        resolve(null);
                    } finally {
                        cleanup();
                    }
                };

                if (playPromise !== undefined) {
                    playPromise.then(() => {
                        // Delay 200ms to allow frame painting after play start
                        setTimeout(capture, 200);
                    }).catch(() => {
                        // Play failed (e.g. browser policy), try capturing anyway after longer delay
                        setTimeout(capture, 500);
                    });
                } else {
                    // Older browsers
                    setTimeout(capture, 500);
                }
            };

            video.onerror = () => {
                cleanup();
                resolve(null);
            };
        });
    }

    // Handle Video Uploads
    if (els.bgVideoUpload) {
        els.bgVideoUpload.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (file) {
                // Use Blob URL for performance
                const videUrl = URL.createObjectURL(file);
                // Generate Thumbnail
                const thumbUrl = await generateVideoThumbnail(file);

                const song = getCurrentSong();
                if (song) {
                    song.background = videUrl;
                    song.backgroundThumbnail = thumbUrl || '';
                    song.backgroundType = 'video';

                    if (els.bgDimSlider) {
                        song.dimOpacity = parseInt(els.bgDimSlider.value, 10);
                    }

                    updatePreviews();
                    broadcastSlide();
                    // Note: Blob URLs cannot be persistently saved to localStorage
                }
            }
        });
    }

    if (els.bgDimSlider) {
        els.bgDimSlider.addEventListener('input', (e) => {
            const song = getCurrentSong();
            if (song) {
                const val = parseInt(e.target.value, 10);
                song.dimOpacity = val;
                if (els.bgDimDisplay) els.bgDimDisplay.textContent = `${val}%`;
                updatePreviews();
                broadcastSlide();
            }
        });

        els.bgDimSlider.addEventListener('change', () => {
            saveCurrentState();
        });
    }

    // --- New Color Picker Logic ---
    function onColorChange(e) {
        console.log('=== COLOR PICKER EVENT TRIGGERED ===');
        console.log('Event type:', e.type);
        console.log('New color value:', e.target.value);

        e.stopPropagation();

        const color = e.target.value;
        const song = getCurrentSong();

        console.log('Current song object:', song);
        console.log('songs array:', songs);
        console.log('currentSongId:', currentSongId);

        if (!song) {
            console.error('ERROR: No current song found!');
            alert('노래를 먼저 선택하거나 가사를 입력해주세요.');
            return;
        }

        console.log('Old background:', song.background);
        song.background = color;
        console.log('New background:', song.background);

        els.bgOptions.forEach(o => o.classList.remove('active'));
        if (els.customColorBtn) els.customColorBtn.classList.add('active');

        console.log('Calling updatePreviews...');
        updatePreviews();

        console.log('Calling broadcastSlide...');
        broadcastSlide();

        if (e.type === 'change') {
            console.log('Saving state...');
            saveCurrentState();
        }

        console.log('=== COLOR CHANGE COMPLETE ===\n');
    }

    // --- Manual Color Input (Reliable Fallback) ---
    if (els.customColorBtn) {
        els.customColorBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const song = getCurrentSong();
            if (!song) return alert('먼저 노래를 선택하거나 가사를 입력해주세요.');

            const currentColor = song.background || '#000000';
            let newColor = prompt('HEX 색상 코드를 입력하세요 (예: #000000):', currentColor);

            if (newColor) {
                // Auto-add '#' if missing
                if (!newColor.startsWith('#') && /^[0-9A-Fa-f]{6}$/.test(newColor)) {
                    newColor = '#' + newColor;
                }

                if (/^#[0-9A-Fa-f]{6}$/.test(newColor)) {
                    song.background = newColor;

                    // Update UI
                    els.bgOptions.forEach(o => o.classList.remove('active'));
                    els.customColorBtn.classList.add('active');

                    updatePreviews();
                    broadcastSlide();
                    saveCurrentState();
                    console.log('✅ Background changed to:', newColor);
                } else {
                    alert('올바른 색상 코드가 아닙니다. (예: #ff0000)');
                }
            }
        });
    }

    // Remove old realColorInput listeners if any logic remains
    if (els.realColorInput) {
        // Just in case it still exists in DOM
        els.realColorInput.style.display = 'none';
    }

    // --- API & AI ---

    function showLoading(msg) { els.loadingOverlay.classList.remove('hidden'); els.loadingText.textContent = msg; }
    function hideLoading() { els.loadingOverlay.classList.add('hidden'); }

    els.fetchYoutubeBtn.addEventListener('click', async () => {
        if (!els.youtubeUrl.value) return alert("URL 필요");
        showLoading("AI가 가사를 생성하고 있습니다...");
        try {
            const res = await fetch('/api/ai/youtube', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url: els.youtubeUrl.value })
            });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            els.lyricsInput.value = data.lyrics;
            saveCurrentState();
            switchTab('manual');
        } catch (e) { alert(e.message); } finally { hideLoading(); }
    });

    // OCR Upload - 드롭존 클릭 시 파일 선택창 열기
    els.ocrDropZone.addEventListener('click', () => {
        els.ocrUpload.click();
    });

    els.ocrUpload.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        showLoading("악보 분석 중...");
        const formData = new FormData();
        formData.append('image', file);
        try {
            const res = await fetch('/api/ai/ocr', {
                method: 'POST',
                body: formData
            });
            const data = await res.json();
            if (data.error) throw new Error(data.error);
            els.lyricsInput.value = data.lyrics;
            saveCurrentState();
            switchTab('manual');
        } catch (e) { alert(e.message); } finally { hideLoading(); }
    });

    // Recommendations
    els.recommendBtn.addEventListener('click', () => els.recommendModal.classList.remove('hidden'));
    els.closeModal.addEventListener('click', () => els.recommendModal.classList.add('hidden'));
    els.themeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            // ... theme logic ...
            const theme = btn.dataset.theme;
            let bgVal = '';
            switch (theme) {
                case 'worship': bgVal = 'linear-gradient(to right, #f83600 0%, #f9d423 100%)'; break;
                case 'calm': bgVal = 'linear-gradient(to top, #30cfd0 0%, #330867 100%)'; break;
                case 'joy': bgVal = 'linear-gradient(120deg, #d4fc79 0%, #96e6a1 100%)'; break;
                case 'blood': bgVal = 'linear-gradient(to right, #ed213a, #93291e)'; break;
            }
            getCurrentSong().background = bgVal;
            updatePreviews();
            broadcastSlide();
            els.recommendModal.classList.add('hidden');
        });
    });

    // --- Action Handlers (Restored) ---
    els.openProjectorBtn.addEventListener('click', () => {
        const width = 1000;
        const height = 600;
        const left = (window.screen.width - width) / 2;
        const top = (window.screen.height - height) / 2;

        window.open('projector.html', 'WorshipFlowProjector', `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,location=no,status=no`);

        // Re-broadcast after short delay
        setTimeout(broadcastSlide, 1000);
    });

    els.fullscreenBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
            els.livePreviewStage.requestFullscreen().catch(err => {
                console.error('Fullscreen error:', err);
                document.documentElement.requestFullscreen();
            });
        } else {
            document.exitFullscreen();
        }
    });

    // Handle fullscreen change - adjust font sizes
    function handleFullscreenChange() {
        const song = getCurrentSong();
        if (!song) return;

        const paragraphs = els.liveSlideContent.querySelectorAll('p');

        if (document.fullscreenElement) {
            // In fullscreen - use full font size
            paragraphs.forEach(p => {
                p.style.fontSize = `${song.fontSize}vw`;
            });
        } else {
            // Exit fullscreen - use preview scaled size
            const previewFontSize = song.fontSize * 0.45; // Match CSS scale logic
            paragraphs.forEach(p => {
                p.style.fontSize = `${previewFontSize}vw`;
            });
        }
    }

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    els.addSongBtn.addEventListener('click', addSong);

    // ========== 저장/불러오기 기능 ==========

    // 현재 곡 저장
    async function saveCurrentSong() {
        const song = getCurrentSong();
        if (!song || !song.lyrics || song.lyrics.length === 0) {
            return alert('저장할 가사가 없습니다. 가사를 먼저 입력해주세요.');
        }

        try {
            showLoading('찬양 저장 중...');

            const response = await fetch('/api/songs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: song.title,
                    lyrics: song.lyrics,
                    backgroundType: song.backgroundType || 'color',
                    background: song.background || '#000000',
                    backgroundThumbnail: song.backgroundThumbnail || null,
                    fontSize: song.fontSize,
                    dimOpacity: song.dimOpacity || 0
                })
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data.error);

            alert(`"${song.title}" 저장 완료!`);
        } catch (error) {
            console.error('Save error:', error);
            alert('저장 실패: ' + error.message);
        } finally {
            hideLoading();
        }
    }

    // 저장된 찬양 목록 불러오기
    async function loadSavedSongsList() {
        try {
            const response = await fetch('/api/songs');
            const songs = await response.json();
            renderSavedSongsList(songs);
        } catch (error) {
            console.error('Load list error:', error);
            els.savedSongsList.innerHTML = '<p class="empty-message">목록을 불러오는데 실패했습니다.</p>';
        }
    }

    // 저장된 찬양 목록 렌더링
    function renderSavedSongsList(savedSongs) {
        if (!savedSongs || savedSongs.length === 0) {
            els.savedSongsList.innerHTML = '<p class="empty-message">저장된 찬양이 없습니다.</p>';
            return;
        }

        els.savedSongsList.innerHTML = savedSongs.map(song => {
            const date = new Date(song.updatedAt).toLocaleDateString('ko-KR');
            const bgIcon = song.backgroundType === 'video' ? '🎬' :
                song.backgroundType === 'image' ? '🖼️' : '🎨';
            return `
                <div class="saved-song-item" data-id="${song.id}">
                    <div class="song-info" onclick="loadSongFromDB(${song.id})">
                        <span class="song-title">${bgIcon} ${song.title}</span>
                        <span class="song-meta">수정: ${date}</span>
                    </div>
                    <div class="song-actions">
                        <button onclick="loadSongFromDB(${song.id})" title="불러오기"><i class="ph ph-download-simple"></i></button>
                        <button class="delete-btn" onclick="deleteSongFromDB(${song.id}, event)" title="삭제"><i class="ph ph-trash"></i></button>
                    </div>
                </div>
            `;
        }).join('');
    }

    // 저장된 찬양 불러와서 현재 곡에 적용
    window.loadSongFromDB = async function (id) {
        try {
            showLoading('불러오는 중...');
            const response = await fetch(`/api/songs/${id}`);
            const savedSong = await response.json();

            if (!response.ok) throw new Error(savedSong.error);

            // 현재 곡에 적용
            const currentSong = getCurrentSong();
            currentSong.title = savedSong.title;
            currentSong.lyrics = savedSong.lyrics;
            currentSong.backgroundType = savedSong.backgroundType;
            currentSong.background = savedSong.background;
            currentSong.backgroundThumbnail = savedSong.backgroundThumbnail;
            currentSong.fontSize = savedSong.fontSize;
            currentSong.dimOpacity = savedSong.dimOpacity;
            currentSong.verseIndex = 0;

            // UI 업데이트
            els.lyricsInput.value = currentSong.lyrics.join('\n\n');
            els.fontSizeSlider.value = currentSong.fontSize;
            els.fontSizeDisplay.textContent = `${currentSong.fontSize}vw`;
            if (els.bgDimSlider) {
                els.bgDimSlider.value = currentSong.dimOpacity || 0;
                if (els.bgDimDisplay) els.bgDimDisplay.textContent = `${currentSong.dimOpacity || 0}%`;
            }

            renderSongList();
            updatePreviews();
            broadcastSlide();

            // 모달 닫기
            els.savedSongsModal.classList.add('hidden');

            // 비디오 배경 안내
            if (savedSong.backgroundType === 'video') {
                alert(`"${savedSong.title}" 불러오기 완료!\n\n※ 비디오 파일은 저장되지 않습니다. 비디오를 다시 선택해주세요.`);
            }
        } catch (error) {
            console.error('Load song error:', error);
            alert('불러오기 실패: ' + error.message);
        } finally {
            hideLoading();
        }
    };

    // 저장된 찬양 삭제
    window.deleteSongFromDB = async function (id, event) {
        event.stopPropagation();
        if (!confirm('정말 삭제하시겠습니까?')) return;

        try {
            const response = await fetch(`/api/songs/${id}`, { method: 'DELETE' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error);

            // 목록 새로고침
            loadSavedSongsList();
        } catch (error) {
            console.error('Delete error:', error);
            alert('삭제 실패: ' + error.message);
        }
    };

    // 이벤트 리스너
    els.saveSongBtn.addEventListener('click', saveCurrentSong);

    els.loadSongBtn.addEventListener('click', () => {
        els.savedSongsModal.classList.remove('hidden');
        loadSavedSongsList();
    });

    els.closeSavedSongsModal.addEventListener('click', () => {
        els.savedSongsModal.classList.add('hidden');
    });

    // 모달 외부 클릭 시 닫기
    els.savedSongsModal.addEventListener('click', (e) => {
        if (e.target === els.savedSongsModal) {
            els.savedSongsModal.classList.add('hidden');
        }
    });

    // Initial Init
    renderSongList();
    updatePreviews();
});

// Helper for tabs
function switchTab(tabId) {
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
    document.getElementById(`tab-${tabId}`).classList.add('active');
    // button active states...
    const btns = document.querySelectorAll('.tab-btn');
    if (tabId === 'manual') btns[0].classList.add('active');
    if (tabId === 'ai-ocr') btns[1].classList.add('active');
    if (tabId === 'ai-youtube') btns[2].classList.add('active');
}
