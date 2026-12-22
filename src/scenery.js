// All scenery is drawn locally. No external images, font requests or customer data in URLs.
const cardThemes = {
    snow: { sky: '#c5ccfa', dawn: '#ffdfeb', paper: '#ecebff', tint: '#f2efff',
        rock: '#bab8e9', ridge: '#8e90c9', pine: '#696fa8', ink: '#423e6e', accent: '#6a4cb5' },
    peach: { sky: '#fccbd8', dawn: '#ffe9cc', paper: '#ffebe8', tint: '#fff1ed',
        rock: '#e6b2c2', ridge: '#c5849d', pine: '#99617e', ink: '#683c58', accent: '#a43d66' },
    mint: { sky: '#a9e3dc', dawn: '#fff1cf', paper: '#def5ef', tint: '#e3f7f1',
        rock: '#91c8c3', ridge: '#599f9f', pine: '#38767f', ink: '#25505d', accent: '#127267' }
};

// Paths here are fixed artwork, independent of user data and canvas scale.
const sceneryPaths = new Map();
function sceneryPath(d) {
    if (!sceneryPaths.has(d)) sceneryPaths.set(d, new Path2D(d));
    return sceneryPaths.get(d);
}

function paintScenery(ctx, theme, horizon, height) {
    const { sky, dawn, paper, rock, ridge, pine, ink } = theme;
    function circle(x, y, radius, color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, 2 * Math.PI);
        ctx.fill();
    }
    function path(d, color) {
        ctx.fillStyle = color;
        ctx.fill(sceneryPath(d));
    }
    function flake(x, y, size) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(size, size);
        ctx.strokeStyle = '#ffffffdd';
        ctx.lineWidth = 0.11;
        ctx.lineCap = 'round';
        for (let i = 0; i < 6; i++) {
            ctx.rotate(Math.PI / 3);
            ctx.stroke(sceneryPath('M0 0V-1 M-.25 -.78L0 -.55L.25 -.78'));
        }
        ctx.restore();
    }
    function fir(x, y, scale, color) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(scale, scale);
        path('M-4 0v-32h8V0Z', pine);
        for (let i = 0; i < 3; i++) {
            ctx.save();
            ctx.translate(0, -12 - 25 * i);
            ctx.scale(1 - i * .18, 1 - i * .09);
            path('M0 -64Q18 -24 39 -4Q10 6 -39 -4Q-15 -28 0 -64', color);
            path('M0 -64Q14 -34 27 -22Q28 -13 14 -20Q3 -11 -6 -21Q-22 -13 -25 -24Q-13 -35 0 -64', '#fffaff');
            ctx.restore();
        }
        ctx.restore();
    }

    const light = ctx.createLinearGradient(0, 0, 0, horizon + 14);
    light.addColorStop(0, sky);
    light.addColorStop(.64, dawn);
    light.addColorStop(1, paper);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, 1080, height);
    ctx.save();
    ctx.translate(0, horizon - 330);
    circle(871, 139, 93, '#fff5d456');
    circle(871, 139, 72, '#fff8d883');
    circle(871, 139, 56, '#fff9db');
    path('M0 274L112 216L199 280L290 234L411 302L627 159L696 207L757 181L850 236L1021 95L1080 128V360H0Z', rock);
    path('M522 229L627 159L696 207L657 195L651 213L615 184L586 217L574 208Z M921 178L1021 95L1080 128V166L1043 133L1030 156L1013 129L979 170L966 155Z', '#ffffffbf');
    path('M0 268Q176 222 354 305Q508 318 660 231T1080 254V363H0Z', ridge);
    for (let i = 0; i < 31; i++) {
        const x = 370 + i * 25;
        fir(x, 309 - 27 * Math.sin(i / 10), .27 + .29 * (Math.sin(i * 75) + 1) / 2, pine);
    }
    path('M0 269Q141 258 346 293T753 276Q944 224 1080 268V386H0Z', '#f8f8ff');
    fir(714, 290, 1.04, pine);
    fir(649, 305, .77, ridge);
    fir(1060, 293, 1.6, pine);
    // A little chalet, lit windows and drifts of snow.
    path('M781 273V200L857 201L945 207V272Z', pine);
    path('M753 275V213L818 143L881 210V275Z', ink);
    path('M818 145H922L985 218H874Z', ridge);
    path('M923 158V121H945V183Z', ink);
    path('M917 120Q930 107 951 118L950 126H918Z', '#fff');
    path('M730 220L805 139Q810 132 820 132H916Q929 132 934 140L991 210Q997 222 978 223H875L815 154L744 226Q731 233 730 220', '#fffaff');
    path('M776 252V218H807V252ZM826 277V216H852V277ZM898 251V226H923V251Z', '#ffd79a');
    path('M777 220H804V240H777Z M899 226H921V246H899Z', '#fff6ce');
    path('M789 217H793V253H789ZM775 233H808V237H775ZM909 224H912V253H909Z', ink);
    circle(816, 187, 10, '#ffe2b0');
    fir(973, 317, 1.38, ridge);
    fir(1024, 326, .8, pine);
    fir(85, 320, .96, pine);
    fir(147, 312, .67, ridge);
    path('M0 292Q140 325 337 303T646 285Q730 257 819 277Q896 251 965 278L1080 313V383H0Z', paper);
    path('M657 299Q720 259 837 278Q750 274 657 299 M794 279Q966 240 1080 298V330Q955 267 794 279', '#ffffffad');
    for (let i = 1; i < 77; i++) {
        circle((i * 477) % 1097, (i * i * 17) % 301, 1.6 + i % 4, '#ffffffab');
    }
    flake(716, 79, 26);
    flake(568, 147, 15);
    flake(1005, 54, 14);
    flake(288, 267, 19);
    ctx.restore();
    flake(132, height - 133, 30);
    flake(943, height - 148, 23);
    flake(1007, height - 84, 11);
    flake(77, height - 74, 12);
}
