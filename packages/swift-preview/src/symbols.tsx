// SF Symbol names drawn with open-source look-alikes. Apple's symbols cannot be bundled.
import { useId, useLayoutEffect, useRef } from 'react';
import {
  Accessibility, Activity, AlarmClock, AlertCircle, AlertTriangle, AlignCenter, AlignJustify, AlignLeft, AlignRight, Aperture, Apple, Archive, ArrowDown, ArrowDownCircle, ArrowDownLeft, ArrowLeft, ArrowLeftRight, ArrowRight,
  ArrowRightCircle, ArrowUp, ArrowUpCircle, ArrowUpDown, ArrowUpRight, ArrowUpToLine, Asterisk, Atom, AtSign, Award, Baby, BadgeCheck, Banknote, Barcode, Bath, Battery, BatteryCharging, BatteryLow, Bed, Beer, Bell, BellDot,
  BellOff, Bike, Bird, Bitcoin, Bluetooth, Bold, Book, Bookmark, BookMarked, BookOpen, Box, Brain, Briefcase, Brush, Bug, Building2, Bus, Cable, Cake, Calculator, Calendar, CalendarCheck, CalendarPlus, CalendarX, Camera, Car,
  Carrot, Cat, ChartLine, ChartNoAxesColumn, ChartPie, ChartScatter, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp, Circle, CircleAlert, CircleArrowLeft, CircleDot, CircleEllipsis,
  CircleHelp, CircleMinus, CircleParking, CirclePause, CirclePlay, CirclePlus, CircleStop, CircleUser, CircleX, Clapperboard, Clipboard, ClipboardList, Clock, Cloud, CloudDownload, CloudDrizzle, CloudFog, CloudLightning, CloudMoon,
  CloudOff, CloudRain, CloudSnow, CloudSun, CloudUpload, Code, Coffee, Cog, Coins, Columns2, Compass, Contact, CookingPot, Copy, CornerUpLeft, CornerUpRight, Cpu, CreditCard, Crop, Crown, Database, Diamond, Dices, Divide, Dog,
  DollarSign, DoorClosed, DoorOpen, Download, Drama, Droplet, Dumbbell, Ear, Earth, Ellipsis, Equal, Eraser, Euro, Expand, Eye, EyeOff, FastForward, File, FileMinus, FilePlus, FileText, Film, Filter, Fingerprint, Fish,
  Flag, Flame, Flashlight, FlaskConical, Flower2, Folder, FolderPlus, Footprints, Fuel, Gamepad2, Gauge, Gift, GitBranch, Glasses, Globe, GraduationCap, Grid2x2, Grid3x3, Guitar, Hammer, Hand, HardDrive, Hash, Headphones, Heart,
  HeartOff, HeartPulse, Hexagon, Highlighter, History, Home, Hourglass, IdCard, Image as ImageIcon, Images, Inbox, Infinity as InfinityIcon, Info, Italic, JapaneseYen, Key, Keyboard, Lamp, LampDesk, Landmark, Laptop, Layers,
  LayoutGrid, LayoutList, Leaf, Library, Lightbulb, Link, List, ListFilter, ListOrdered, ListTodo, LocateFixed, Lock, LockOpen, LogOut, Luggage, Mail, MailOpen, Map, MapPin, Medal, Megaphone, MemoryStick, Menu, MessageCircle,
  MessageSquare, MessagesSquare, Mic, MicOff, Microscope, Minus, Monitor, Moon, MoonStar, Mountain, Mouse, Move, Music, Navigation, Navigation2, Newspaper, Notebook, Octagon, Package, PackageOpen, Palette, PanelLeft, Paperclip,
  PartyPopper, Pause, PawPrint, Pencil, PenLine, Pentagon, PenTool, Percent, PersonStanding, Phone, PhoneCall, PhoneOff, Piano, Pill, Pin, Pipette, Plane, Play, Plug, Plus, Podcast, Popcorn, PoundSterling, Power, Printer, Puzzle,
  QrCode, Quote, Rabbit, Radio, Rainbow, Receipt, RefreshCw, Refrigerator, Repeat, Rewind, Rocket, RotateCcw, RotateCw, Route, Ruler, Sailboat, Save, Scale, Scan, ScanFace, ScanLine, Scissors, Search, Send, Server, Settings, Share,
  Shield, ShieldAlert, ShieldCheck, Ship, Shirt, ShoppingBag, ShoppingCart, Shrink, Shuffle, Signature, Signpost, SkipBack, SkipForward, SlidersHorizontal, Smartphone, Smile, Snowflake, Sofa, Sparkles, Speaker, Square, SquareCheck,
  SquareMinus, SquarePen, SquarePlus, SquareX, Star, StarHalf, StarOff, Stethoscope, StickyNote, Store, Strikethrough, Sun, Sunrise, Sunset, Syringe, Table, Tablet, Tag, Target, Tent, Terminal, Thermometer, ThermometerSun,
  ThumbsDown, ThumbsUp, Ticket, Timer, Tornado, Train, TramFront, Trash2, TreePine, TrendingDown, Triangle, Trophy, Turtle, Tv, Type, type LucideIcon, Umbrella, Underline, Undo2, User, UserCheck, UserMinus, UserPlus, Users, UserX,
  Utensils, Video, VideoOff, Volleyball, Volume, Volume1, Volume2, VolumeX, Wallet, WandSparkles, Watch, Waves, Wifi, WifiOff, Wind, Wine, Wrench, X, Zap, ZapOff,
} from 'lucide-react';

const MAP: Record<string, LucideIcon> = {
  'alarm': AlarmClock, 'exclamationmark.circle': AlertCircle, 'exclamationmark.triangle': AlertTriangle, 'apple.logo': Apple, 'archivebox': Archive,
  'arrow.down': ArrowDown, 'arrow.down.circle': ArrowDownCircle, 'arrow.left': ArrowLeft, 'arrow.backward': ArrowLeft, 'arrow.right': ArrowRight, 'arrow.forward': ArrowRight, 'arrow.right.circle': ArrowRightCircle,
  'arrow.up': ArrowUp, 'arrow.up.circle': ArrowUpCircle, 'arrow.up.arrow.down': ArrowUpDown, 'at': AtSign, 'battery.100': Battery, 'bell': Bell, 'bell.slash': BellOff, 'bold': Bold,
  'book': Book, 'book.closed': Book, 'bookmark': Bookmark, 'briefcase': Briefcase, 'ant': Bug, 'ladybug': Bug, 'building.2': Building2, 'building': Building2, 'function': Calculator, 'calendar': Calendar, 'camera': Camera, 'car': Car,
  'chart.bar': ChartNoAxesColumn, 'chart.line.uptrend.xyaxis': ChartLine, 'chart.xyaxis.line': ChartLine, 'chart.pie': ChartPie, 'checkmark': Check, 'checkmark.circle': CheckCircle2, 
  'chevron.down': ChevronDown, 'chevron.left': ChevronLeft, 'chevron.backward': ChevronLeft, 'chevron.right': ChevronRight, 'chevron.forward': ChevronRight, 'chevron.up': ChevronUp, 
  'circle': Circle, 'questionmark.circle': CircleHelp, 'minus.circle': CircleMinus, 'plus.circle': CirclePlus, 'person.circle': CircleUser, 'person.crop.circle': CircleUser, 'xmark.circle': CircleX,
  'doc.on.clipboard': Clipboard, 'clipboard': Clipboard, 'clock': Clock, 'cloud': Cloud, 'cloud.rain': CloudRain, 'cloud.sun': CloudSun, 'chevron.left.forwardslash.chevron.right': Code, 'cup.and.saucer': Coffee,
  'doc.on.doc': Copy, 'creditcard': CreditCard, 'diamond': Diamond, 'dice': Dices, 'dog': Dog, 'arrow.down.to.line': Download, 'square.and.arrow.down': Download, 'drop': Droplet, 'dumbbell': Dumbbell, 'ear': Ear,
  'ellipsis': Ellipsis, 'arrow.up.left.and.arrow.down.right': Expand, 'eye': Eye, 'eye.slash': EyeOff, 'forward': FastForward, 'doc': File, 'doc.text': FileText, 'line.3.horizontal.decrease.circle': Filter,
  'flag': Flag, 'flame': Flame, 'folder': Folder, 'gamecontroller': Gamepad2, 'gift': Gift, 'globe': Globe, 'network': Globe, 'graduationcap': GraduationCap, 'square.grid.2x2': Grid2x2, 'hammer': Hammer, 'hand.raised': Hand, 'hand.wave': Hand,
  'headphones': Headphones, 'heart': Heart, 'clock.arrow.circlepath': History, 'house': Home, 'hourglass': Hourglass, 'photo': ImageIcon, 'photo.on.rectangle': ImageIcon, 'tray': Inbox, 'info.circle': Info, 'info': Info, 'italic': Italic, 'key': Key,
  'laptopcomputer': Laptop, 'square.stack': Layers, 'square.stack.3d.up': Layers, 'leaf': Leaf, 'lightbulb': Lightbulb, 'link': Link, 'list.bullet': List, 'list.dash': List, 'checklist': ListTodo, 'lock': Lock, 'lock.open': LockOpen,
  'rectangle.portrait.and.arrow.right': LogOut, 'envelope': Mail, 'map': Map, 'mappin': MapPin, 'mappin.and.ellipse': MapPin, 'mappin.circle': MapPin, 'line.3.horizontal': Menu, 'message': MessageCircle, 'bubble.left': MessageCircle,
  'bubble.right': MessageCircle, 'mic': Mic, 'mic.slash': MicOff, 'minus': Minus, 'desktopcomputer': Monitor, 'display': Monitor, 'moon': Moon, 'moon.stars': Moon, 'music.note': Music, 'location': Navigation, 'shippingbox': Package,
  'paintpalette': Palette, 'paintbrush': Palette, 'paperclip': Paperclip, 'pause': Pause, 'pawprint': PawPrint, 'pencil': Pencil, 'percent': Percent, 'phone': Phone, 'pin': Pin, 'airplane': Plane, 'play': Play, 
  'plus': Plus, 'power': Power, 'printer': Printer, 'qrcode': QrCode, 'receipt': Receipt, 'arrow.clockwise': RefreshCw, 'arrow.triangle.2.circlepath': RefreshCw, 'repeat': Repeat, 'backward': Rewind,
  'ruler': Ruler, 'square.and.arrow.down.on.square': Save, 'scissors': Scissors, 'magnifyingglass': Search, 'paperplane': Send, 'gear': Settings, 'gearshape': Settings, 'square.and.arrow.up': Share, 'shield': Shield, 'lock.shield': Shield,
  'bag': ShoppingBag, 'cart': ShoppingCart, 'shuffle': Shuffle, 'backward.end': SkipBack, 'forward.end': SkipForward, 'slider.horizontal.3': SlidersHorizontal, 'iphone': Smartphone, 'face.smiling': Smile, 'snowflake': Snowflake,
  'sparkles': Sparkles, 'square': Square, 'stop': Square, 'checkmark.square': SquareCheck, 'square.and.pencil': SquarePen, 'star': Star, 'sun.max': Sun, 'sun.min': Sun, 'sunrise': Sunrise, 'sunset': Sunset, 'tag': Tag, 'target': Target,
  'terminal': Terminal, 'thermometer': Thermometer, 'thermometer.medium': Thermometer, 'hand.thumbsdown': ThumbsDown, 'hand.thumbsup': ThumbsUp, 'ticket': Ticket, 'timer': Timer, 'stopwatch': Timer, 'trash': Trash2,
  'triangle': Triangle, 'trophy': Trophy, 'tv': Tv, 'umbrella': Umbrella, 'arrow.uturn.backward': Undo2, 'person': User, 'person.badge.plus': UserPlus, 'person.2': Users, 'person.3': Users, 'fork.knife': Utensils, 'video': Video,
  'speaker.wave.2': Volume2, 'speaker.wave.3': Volume2, 'speaker.slash': VolumeX, 'wallet.pass': Wallet, 'wand.and.stars': WandSparkles, 'applewatch': Watch, 'wifi': Wifi, 'wifi.slash': WifiOff, 'wind': Wind, 'wrench': Wrench,
  'wrench.and.screwdriver': Wrench, 'xmark': X, 'bolt': Zap, 'dot.radiowaves.left.and.right': Bluetooth, 'swift': Rocket, 'rocket': Rocket, 
  'bicycle': Bike, 'figure.outdoor.cycle': Bike, 'books.vertical': Library, 'speaker': Volume, 'speaker.wave.1': Volume1, 'figure.run': PersonStanding, 'figure.walk': PersonStanding, 'figure.stand': PersonStanding,
  'figure.mind.and.body': PersonStanding, 'figure.yoga': PersonStanding, 'figure.strengthtraining.traditional': Dumbbell, 'ellipsis.circle': CircleEllipsis, 'waveform.path.ecg': Activity, 'waveform': Activity,
  'heart.text.square': HeartPulse, 'shoeprints': Footprints, 'bell.badge': BellDot, 'star.slash': StarOff, 'star.leadinghalf.filled': StarHalf, 'heart.slash': HeartOff, 'mountain.2': Mountain, 'tree': TreePine,
  'camera.macro': Flower2, 'bird': Bird, 'fish': Fish, 'cat': Cat, 'pills': Pill, 'pill': Pill, 'syringe': Syringe, 'stethoscope': Stethoscope, 'brain': Brain, 'brain.head.profile': Brain, 'microscope': Microscope, 'atom': Atom,
  'testtube.2': FlaskConical, 'flask': FlaskConical, 'sailboat': Sailboat, 'ferry': Ship, 'tram': TramFront, 'train.side.front.car': Train, 'bus': Bus, 'fuelpump': Fuel, 'parkingsign.circle': CircleParking,
  'signpost.right': Signpost, 'safari': Compass, 'compass.drawing': Compass, 'location.north': Navigation2, 'scope': Target, 'location.circle': LocateFixed, 'point.topleft.down.to.point.bottomright.curvepath': Route,
  'battery.25': BatteryLow, 'battery.100.bolt': BatteryCharging, 'powerplug': Plug, 'cable.connector': Cable, 'server.rack': Server, 'cylinder': Database, 'internaldrive': HardDrive, 'externaldrive': HardDrive, 'cpu': Cpu,
  'memorychip': MemoryStick, 'keyboard': Keyboard, 'computermouse': Mouse, 'hifispeaker': Speaker, 'radio': Radio, 'antenna.radiowaves.left.and.right': Podcast, 'pianokeys': Piano, 'guitars': Guitar, 'film': Film,
  'movieclapper': Clapperboard, 'camera.aperture': Aperture, 'photo.stack': Images, 'crop': Crop, 'paintbrush.pointed': Brush, 'eyedropper': Pipette, 'eraser': Eraser, 'highlighter': Highlighter, 'pencil.tip': PenTool,
  'pencil.line': PenLine, 'signature': Signature, 'textformat': Type, 'textformat.size': Type, 'underline': Underline, 'strikethrough': Strikethrough, 'text.alignleft': AlignLeft, 'text.aligncenter': AlignCenter,
  'text.alignright': AlignRight, 'text.justify': AlignJustify, 'list.number': ListOrdered, 'line.3.horizontal.decrease': ListFilter, 'tablecells': Table, 'rectangle.split.2x1': Columns2, 'sidebar.left': PanelLeft,
  'rectangle.grid.2x2': LayoutGrid, 'list.bullet.rectangle': LayoutList, 'square.grid.3x3': Grid3x3, 'arrow.down.right.and.arrow.up.left': Shrink, 'arrow.up.and.down.and.arrow.left.and.right': Move, 'rotate.left': RotateCcw,
  'rotate.right': RotateCw, 'arrow.counterclockwise': RotateCcw, 'infinity': InfinityIcon, 'stop.circle': CircleStop, 'pause.circle': CirclePause, 'play.circle': CirclePlay, 'folder.badge.plus': FolderPlus,
  'doc.badge.plus': FilePlus, 'doc.badge.minus': FileMinus, 'envelope.open': MailOpen, 'bubble.left.and.bubble.right': MessagesSquare, 'text.bubble': MessageSquare, 'quote.opening': Quote, 'quote.bubble': Quote,
  'phone.connection': PhoneCall, 'phone.down': PhoneOff, 'video.slash': VideoOff, 'person.text.rectangle': IdCard, 'person.crop.rectangle': Contact, 'checkmark.seal': BadgeCheck, 'checkmark.shield': ShieldCheck,
  'exclamationmark.shield': ShieldAlert, 'touchid': Fingerprint, 'faceid': ScanFace, 'viewfinder': Scan, 'barcode': Barcode, 'barcode.viewfinder': ScanLine, 'party.popper': PartyPopper, 'birthday.cake': Cake, 'wineglass': Wine,
  'mug': Beer, 'carrot': Carrot, 'frying.pan': CookingPot, 'refrigerator': Refrigerator, 'bathtub': Bath, 'bed.double': Bed, 'sofa': Sofa, 'lamp.desk': LampDesk, 'lamp.table': Lamp, 'door.left.hand.open': DoorOpen,
  'door.left.hand.closed': DoorClosed, 'storefront': Store, 'building.columns': Landmark, 'tent': Tent, 'suitcase': Luggage, 'banknote': Banknote, 'dollarsign': DollarSign, 'dollarsign.circle': Coins, 'eurosign': Euro,
  'sterlingsign': PoundSterling, 'yensign': JapaneseYen, 'bitcoinsign.circle': Bitcoin, 'chart.line.downtrend.xyaxis': TrendingDown, 'arrow.up.right': ArrowUpRight, 'arrow.down.left': ArrowDownLeft,
  'chart.bar.xaxis': ChartNoAxesColumn, 'chart.dots.scatter': ChartScatter, 'gauge': Gauge, 'gauge.with.needle': Gauge, 'speedometer': Gauge, 'thermometer.sun': ThermometerSun, 'tornado': Tornado, 'cloud.bolt': CloudLightning,
  'cloud.snow': CloudSnow, 'cloud.fog': CloudFog, 'cloud.drizzle': CloudDrizzle, 'cloud.moon': CloudMoon, 'rainbow': Rainbow, 'humidity': Droplet, 'water.waves': Waves, 'moon.zzz': MoonStar, 'globe.americas': Earth,
  'globe.europe.africa': Earth, 'puzzlepiece': Puzzle, 'gearshape.2': Cog, 'bolt.slash': ZapOff, 'flashlight.on': Flashlight, 'scalemass': Scale, 'megaphone': Megaphone, 'newspaper': Newspaper, 'book.pages': BookOpen,
  'text.book.closed': BookMarked, 'note.text': StickyNote, 'note': Notebook, 'calendar.badge.plus': CalendarPlus, 'calendar.badge.checkmark': CalendarCheck, 'calendar.badge.exclamationmark': CalendarX, 'tshirt': Shirt,
  'eyeglasses': Glasses, 'crown': Crown, 'medal': Medal, 'rosette': Award, 'hand.point.up.left': Hand, 'figure.2.and.child.holdinghands': Users, 'hare': Rabbit, 'tortoise': Turtle, 'accessibility': Accessibility,
  'figure.child': Baby, 'person.badge.minus': UserMinus, 'person.crop.circle.badge.checkmark': UserCheck, 'person.crop.circle.badge.xmark': UserX, 'arrow.left.circle': CircleArrowLeft, 'arrow.uturn.left': CornerUpLeft,
  'arrow.uturn.right': CornerUpRight, 'arrowshape.turn.up.left': CornerUpLeft, 'arrowshape.turn.up.right': CornerUpRight, 'arrow.left.arrow.right': ArrowLeftRight, 'arrow.up.to.line': ArrowUpToLine,
  'icloud.and.arrow.up': CloudUpload, 'icloud.and.arrow.down': CloudDownload, 'icloud': Cloud, 'icloud.slash': CloudOff, 'plus.square': SquarePlus, 'minus.square': SquareMinus, 'xmark.square': SquareX,
  'smallcircle.filled.circle': CircleDot, 'largecircle.circle': CircleDot, 'hexagon': Hexagon, 'pentagon': Pentagon, 'octagon': Octagon, 'asterisk': Asterisk, 'number': Hash, 'equal': Equal, 'divide': Divide,
  'chevron.up.chevron.down': ChevronsUpDown, 'plus.app': SquarePlus, 'list.clipboard': ClipboardList, 'questionmark': CircleHelp, 'exclamationmark': CircleAlert, 'ipad': Tablet, 'tv.and.mediabox': Tv, 'bubble': MessageCircle,
  'app': Square, 'circle.grid.3x3': Grid3x3, 'arrow.triangle.branch': GitBranch, 'cube': Box, 'shippingbox.and.arrow.backward': PackageOpen, 'sparkle': Sparkles, 'theatermasks': Drama, 'popcorn': Popcorn, 'basketball': Volleyball,
  'football': Trophy, 'soccerball': Volleyball, 'tennis.racket': Volleyball, 'baseball': Volleyball,
};

// Filled glyphs whose inner strokes must be knocked out of the filled shape.
const KNOCKOUT = new Set([Earth, Globe, ImageIcon, CheckCircle2, AlertCircle, AlertTriangle, CircleHelp, CircleMinus, CirclePlus, CircleX, Info, Clock, ArrowDownCircle, ArrowRightCircle, ArrowUpCircle, SquareCheck, Settings, CircleUser, Calendar, CircleEllipsis, CirclePlay, CirclePause, CircleStop, CircleArrowLeft, CircleParking, BadgeCheck, ShieldCheck, ShieldAlert, Volleyball, Cog]);

/** Glyphs made only of lines. Filling them would join their ends, so `.fill` draws them thicker. */
const LINES = new Set([ChartNoAxesColumn, ChartLine]);

const FILL = /\.fill(?=\.|$)/;
/** The look-alike for an SF Symbol. Variants such as `.fill` or `.badge.plus` fall back to their base symbol. */
export function glyph(name: string): LucideIcon | undefined {
  const plain = name.replace(FILL, '');
  for (let parts = plain.split('.'); parts.length; parts = parts.slice(0, -1)) { const hit = MAP[parts.join('.')]; if (hit) return hit; }
  return undefined;
}
/** Every symbol name with a look-alike, for search and completion. */
export const symbolNames = () => Object.keys(MAP);

/** Which shape of each icon is its body: the one that covers the most area. */
const bodies = new globalThis.Map<LucideIcon, number>();
function bodyOf(Icon: LucideIcon, shapes: SVGElement[]): number {
  const known = bodies.get(Icon);
  if (known !== undefined) return known;
  const g = document.createElement('canvas').getContext('2d');
  const area = (e: SVGElement) => {
    const n = (a: string) => Number(e.getAttribute(a) ?? 0);
    const path = e.tagName === 'path' ? new Path2D(e.getAttribute('d') ?? '') : new Path2D();
    if (e.tagName === 'circle') path.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
    if (e.tagName === 'ellipse') path.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2);
    if (e.tagName === 'rect') path.rect(n('x'), n('y'), n('width'), n('height'));
    let inside = 0;
    for (let y = 0.5; y < 24; y++) for (let x = 0.5; x < 24; x++) if (g?.isPointInPath(path, x, y)) inside++;
    return inside;
  };
  const sizes = shapes.map(area);
  const best = sizes.indexOf(Math.max(...sizes));
  bodies.set(Icon, best);
  return best;
}
/** A mask of an icon: its body filled, every other line cut away. */
function Body({ icon: Icon, stroke }: { icon: LucideIcon; stroke: number }) {
  const ref = useRef<SVGSVGElement>(null);
  // Once per icon: after this, its shapes are in a different order.
  useLayoutEffect(() => {
    const shapes = [...ref.current!.children] as SVGElement[];
    const body = bodyOf(Icon, shapes);
    shapes.forEach((e, i) => e.toggleAttribute('data-body', i === body));
    // The body goes underneath, so the cut-outs drawn after it stay visible.
    if (shapes[body] && ref.current!.firstElementChild !== shapes[body]) ref.current!.prepend(shapes[body]);
  }, [Icon]);
  return <Icon ref={ref} width={24} height={24} strokeWidth={stroke} className="sym-mask" />;
}

/** `paint` is a CSS gradient; linear ones are repeated as an SVG gradient so strokes can use them. */
export function Symbol({ name, size, weight, fit, paint }: { name: string; size: number; weight: number; fit?: boolean; paint?: string }) {
  const id = useId();
  const filled = /\.fill$|\.fill\./.test(name) || name === 'apple.logo' || name === 'swift';
  const Icon = glyph(name);
  const px = size * 1.18;
  const style = fit ? { width: '100%', height: '100%' } : { width: px, height: px, flex: 'none' };
  // Names such as chevron.forward follow the reading direction; chevron.right never does.
  const mirror = /\b(forward|backward)\b/.test(name) && !/^(forward|backward|go)/.test(name);
  if (!Icon) {
    return (
      <svg viewBox="0 0 24 24" style={style} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="3 2.5" data-missing-symbol={name} role="img" aria-label={`“${name}” has no preview glyph`}>
        <rect x="4" y="4" width="16" height="16" rx="4" />
      </svg>
    );
  }
  const lines = filled && LINES.has(Icon);
  const stroke = lines ? 4 : weight >= 700 ? 2.8 : weight >= 600 ? 2.4 : weight <= 300 ? 1.2 : 1.9;
  const knock = filled && KNOCKOUT.has(Icon);
  const linear = /^linear-gradient\((?:to ([\w ]+), )?(.*)\)$/s.exec(paint ?? '');
  const ink = linear ? `url(#${id})` : 'currentColor';
  // Filled symbols with inner details, such as a globe's continents, show those details as cut-outs.
  const icon = knock
    ? <svg viewBox="0 0 24 24" style={style} className={mirror ? 'sw-mirror' : undefined} aria-hidden><defs><mask id={`${id}k`} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><Body icon={Icon} stroke={stroke} /></mask></defs><rect width="24" height="24" fill={ink} mask={`url(#${id}k)`} /></svg>
    : <Icon style={style} strokeWidth={stroke} stroke={ink} fill={filled && !lines ? ink : 'none'} className={mirror ? 'sw-mirror' : undefined} aria-hidden />;
  if (!linear) return icon;
  const stops = linear[2].split(/,(?![^(]*\))/).map((c) => c.trim());
  const to = linear[1] ?? 'bottom';
  const at = (near: string, far: string) => (to.includes(far) ? [0, 24] : to.includes(near) ? [24, 0] : [0, 0]);
  const [[x1, x2], [y1, y2]] = [at('left', 'right'), at('top', 'bottom')];
  return <>{icon}<svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><linearGradient id={id} gradientUnits="userSpaceOnUse" x1={x1} x2={x2} y1={y1} y2={y2}>{stops.map((c, i) => <stop key={i} offset={i / Math.max(1, stops.length - 1)} style={{ stopColor: c.replace(/ [\d.]+%$/, '') }} />)}</linearGradient></svg></>;
}
