// SF Symbol names drawn with open-source look-alikes. Apple's symbols cannot be bundled.
import {
  AlarmClock, AlertCircle, AlertTriangle, Apple, Archive, ArrowDown, ArrowDownCircle, ArrowLeft, ArrowRight, ArrowRightCircle, ArrowUp, ArrowUpCircle, ArrowUpDown, AtSign, Battery, Bell, BellOff, Bluetooth,
  Bold, Book, Bookmark, Briefcase, Bug, Building2, Calculator, Calendar, Camera, Car, ChartBar, ChartLine, ChartPie, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleHelp,
  CircleMinus, CirclePlus, CircleUser, CircleX, Clipboard, Clock, Cloud, CloudRain, CloudSun, Code, Coffee, Copy, CreditCard, Diamond, Dices, Dog, Download, Droplet, Dumbbell, Ear, Ellipsis, Expand, Eye, EyeOff,
  FastForward, File, FileText, Filter, Flag, Flame, Folder, Gamepad2, Gift, Globe, GraduationCap, Grid2x2, Hammer, Hand, Headphones, Heart, History, Home, Hourglass, Image as ImageIcon, Inbox, Info, Italic, Key,
  Laptop, Layers, Leaf, Lightbulb, Link, List, ListTodo, Lock, LockOpen, LogOut, Mail, Map, MapPin, Menu, MessageCircle, Mic, MicOff, Minus, Monitor, Moon, Music, Navigation, Package, Palette, Paperclip, Pause, PawPrint,
  Pencil, Percent, Phone, Pin, Plane, Play, Plus, Power, Printer, QrCode, Receipt, RefreshCw, Repeat, Rewind, Rocket, Ruler, Save, Scissors, Search, Send, Settings, Share, Shield, ShoppingBag, ShoppingCart, Shuffle,
  SkipBack, SkipForward, SlidersHorizontal, Smartphone, Smile, Snowflake, Sparkles, Square, SquareCheck, SquarePen, Star, Sun, Sunrise, Sunset, Tag, Target, Terminal, Thermometer, ThumbsDown, ThumbsUp, Ticket,
  Timer, Trash2, Triangle, Trophy, Tv, Umbrella, Undo2, User, UserPlus, Users, Utensils, Video, Volume2, VolumeX, Wallet, WandSparkles, Watch, Wifi, WifiOff, Wind, Wrench, X, Zap, type LucideIcon,
} from 'lucide-react';

const MAP: Record<string, LucideIcon> = {
  'alarm': AlarmClock, 'exclamationmark.circle': AlertCircle, 'exclamationmark.triangle': AlertTriangle, 'apple.logo': Apple, 'archivebox': Archive,
  'arrow.down': ArrowDown, 'arrow.down.circle': ArrowDownCircle, 'arrow.left': ArrowLeft, 'arrow.backward': ArrowLeft, 'arrow.right': ArrowRight, 'arrow.forward': ArrowRight, 'arrow.right.circle': ArrowRightCircle,
  'arrow.up': ArrowUp, 'arrow.up.circle': ArrowUpCircle, 'arrow.up.arrow.down': ArrowUpDown, 'at': AtSign, 'battery.100': Battery, 'bell': Bell, 'bell.slash': BellOff, 'bold': Bold,
  'book': Book, 'book.closed': Book, 'bookmark': Bookmark, 'briefcase': Briefcase, 'ant': Bug, 'ladybug': Bug, 'building.2': Building2, 'building': Building2, 'function': Calculator, 'calendar': Calendar, 'camera': Camera, 'car': Car,
  'chart.bar': ChartBar, 'chart.line.uptrend.xyaxis': ChartLine, 'chart.xyaxis.line': ChartLine, 'chart.pie': ChartPie, 'checkmark': Check, 'checkmark.circle': CheckCircle2, 'checkmark.seal': CheckCircle2,
  'chevron.down': ChevronDown, 'chevron.left': ChevronLeft, 'chevron.backward': ChevronLeft, 'chevron.right': ChevronRight, 'chevron.forward': ChevronRight, 'chevron.up': ChevronUp, 'chevron.up.chevron.down': ArrowUpDown,
  'circle': Circle, 'questionmark.circle': CircleHelp, 'minus.circle': CircleMinus, 'plus.circle': CirclePlus, 'person.circle': CircleUser, 'person.crop.circle': CircleUser, 'xmark.circle': CircleX,
  'doc.on.clipboard': Clipboard, 'clipboard': Clipboard, 'clock': Clock, 'cloud': Cloud, 'cloud.rain': CloudRain, 'cloud.sun': CloudSun, 'chevron.left.forwardslash.chevron.right': Code, 'cup.and.saucer': Coffee,
  'doc.on.doc': Copy, 'creditcard': CreditCard, 'diamond': Diamond, 'dice': Dices, 'dog': Dog, 'arrow.down.to.line': Download, 'square.and.arrow.down': Download, 'drop': Droplet, 'dumbbell': Dumbbell, 'ear': Ear,
  'ellipsis': Ellipsis, 'ellipsis.circle': Ellipsis, 'arrow.up.left.and.arrow.down.right': Expand, 'eye': Eye, 'eye.slash': EyeOff, 'forward': FastForward, 'doc': File, 'doc.text': FileText, 'line.3.horizontal.decrease.circle': Filter,
  'flag': Flag, 'flame': Flame, 'folder': Folder, 'gamecontroller': Gamepad2, 'gift': Gift, 'globe': Globe, 'network': Globe, 'graduationcap': GraduationCap, 'square.grid.2x2': Grid2x2, 'hammer': Hammer, 'hand.raised': Hand, 'hand.wave': Hand,
  'headphones': Headphones, 'heart': Heart, 'clock.arrow.circlepath': History, 'house': Home, 'hourglass': Hourglass, 'photo': ImageIcon, 'photo.on.rectangle': ImageIcon, 'tray': Inbox, 'info.circle': Info, 'info': Info, 'italic': Italic, 'key': Key,
  'laptopcomputer': Laptop, 'square.stack': Layers, 'square.stack.3d.up': Layers, 'leaf': Leaf, 'lightbulb': Lightbulb, 'link': Link, 'list.bullet': List, 'list.dash': List, 'checklist': ListTodo, 'lock': Lock, 'lock.open': LockOpen,
  'rectangle.portrait.and.arrow.right': LogOut, 'envelope': Mail, 'map': Map, 'mappin': MapPin, 'mappin.and.ellipse': MapPin, 'mappin.circle': MapPin, 'line.3.horizontal': Menu, 'message': MessageCircle, 'bubble.left': MessageCircle,
  'bubble.right': MessageCircle, 'mic': Mic, 'mic.slash': MicOff, 'minus': Minus, 'desktopcomputer': Monitor, 'display': Monitor, 'moon': Moon, 'moon.stars': Moon, 'music.note': Music, 'location': Navigation, 'shippingbox': Package,
  'paintpalette': Palette, 'paintbrush': Palette, 'paperclip': Paperclip, 'pause': Pause, 'pawprint': PawPrint, 'pencil': Pencil, 'percent': Percent, 'phone': Phone, 'pin': Pin, 'airplane': Plane, 'play': Play, 'play.circle': Play,
  'plus': Plus, 'power': Power, 'printer': Printer, 'qrcode': QrCode, 'receipt': Receipt, 'arrow.clockwise': RefreshCw, 'arrow.triangle.2.circlepath': RefreshCw, 'arrow.counterclockwise': Undo2, 'repeat': Repeat, 'backward': Rewind,
  'ruler': Ruler, 'square.and.arrow.down.on.square': Save, 'scissors': Scissors, 'magnifyingglass': Search, 'paperplane': Send, 'gear': Settings, 'gearshape': Settings, 'square.and.arrow.up': Share, 'shield': Shield, 'lock.shield': Shield,
  'bag': ShoppingBag, 'cart': ShoppingCart, 'shuffle': Shuffle, 'backward.end': SkipBack, 'forward.end': SkipForward, 'slider.horizontal.3': SlidersHorizontal, 'iphone': Smartphone, 'face.smiling': Smile, 'snowflake': Snowflake,
  'sparkles': Sparkles, 'square': Square, 'stop': Square, 'checkmark.square': SquareCheck, 'square.and.pencil': SquarePen, 'star': Star, 'sun.max': Sun, 'sun.min': Sun, 'sunrise': Sunrise, 'sunset': Sunset, 'tag': Tag, 'target': Target,
  'scope': Target, 'terminal': Terminal, 'thermometer': Thermometer, 'thermometer.medium': Thermometer, 'hand.thumbsdown': ThumbsDown, 'hand.thumbsup': ThumbsUp, 'ticket': Ticket, 'timer': Timer, 'stopwatch': Timer, 'trash': Trash2,
  'triangle': Triangle, 'trophy': Trophy, 'tv': Tv, 'umbrella': Umbrella, 'arrow.uturn.backward': Undo2, 'person': User, 'person.badge.plus': UserPlus, 'person.2': Users, 'person.3': Users, 'fork.knife': Utensils, 'video': Video,
  'speaker.wave.2': Volume2, 'speaker.wave.3': Volume2, 'speaker.slash': VolumeX, 'wallet.pass': Wallet, 'wand.and.stars': WandSparkles, 'applewatch': Watch, 'wifi': Wifi, 'wifi.slash': WifiOff, 'wind': Wind, 'wrench': Wrench,
  'wrench.and.screwdriver': Wrench, 'xmark': X, 'bolt': Zap, 'dot.radiowaves.left.and.right': Bluetooth, 'swift': Rocket, 'rocket': Rocket, 'figure.walk': User, 'figure.run': User,
};

// Filled glyphs whose inner strokes must be knocked out of the filled shape.
const KNOCKOUT = new Set([CheckCircle2, AlertCircle, AlertTriangle, CircleHelp, CircleMinus, CirclePlus, CircleX, Info, Clock, ArrowDownCircle, ArrowRightCircle, ArrowUpCircle, SquareCheck, Settings, CircleUser, Calendar]);

export function Symbol({ name, size, weight, fit }: { name: string; size: number; weight: number; fit?: boolean }) {
  const filled = /\.fill$|\.fill\./.test(name) || name === 'apple.logo' || name === 'swift';
  const Icon = MAP[name.replace(/\.fill/, '')] ?? MAP[name.split('.').slice(0, -1).join('.')] ?? MAP[name.split('.')[0]];
  const px = size * 1.18;
  const style = fit ? { width: '100%', height: '100%' } : { width: px, height: px, flex: 'none' };
  if (!Icon) {
    return (
      <svg viewBox="0 0 24 24" style={style} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="3 2.5" data-missing-symbol={name}>
        <title>{`“${name}” has no preview glyph`}</title>
        <rect x="4" y="4" width="16" height="16" rx="4" />
      </svg>
    );
  }
  const stroke = weight >= 700 ? 2.8 : weight >= 600 ? 2.4 : weight <= 300 ? 1.2 : 1.9;
  const knock = filled && KNOCKOUT.has(Icon);
  return <Icon style={style} strokeWidth={stroke} fill={filled ? 'currentColor' : 'none'} className={knock ? 'sym-knockout' : undefined} aria-hidden />;
}
