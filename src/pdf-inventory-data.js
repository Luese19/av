const common = {
  company: 'MEV',
  assetType: 'EQUIPMENT',
  department: 'AUDIO VISUAL',
  assignedTo: 'Luese Andrey Rivas',
  location: 'OnSite',
  purchaseDate: '',
  purchaseCost: '',
  inventoryCondition: 'Good: Fully functional with minor cosmetic wear',
  status: 'In Use'
};

const groups = [
  { from: 200, to: 206, category: 'Wireless Microphone', description: 'AD UFH 9000 Wireles Microphone', brand: 'AD' },
  { from: 207, to: 207, category: 'Projector', description: 'Acer DLP Projectopr', brand: 'Acer', serials: ['MRJTG1100741200FBB5920'] },
  { from: 208, to: 208, category: 'Projector', description: 'Acer DLP Projectopr', brand: 'Acer', serials: ['MRJSA 11007310007758400'] },
  { from: 209, to: 209, category: 'Projector', description: 'Acer DLP Projectopr', brand: 'Acer', serials: ['MRJTG110007351000EC5920'] },
  { from: 210, to: 210, category: 'Projector', description: '', brand: 'Acer' },
  { from: 211, to: 212, category: '', description: 'Digital Stage Box', brand: 'AD' },
  {
    from: 213, to: 213, category: 'PlayBack', description: 'IPAD', brand: 'Apple', serials: ['ERASED'],
    inventoryCondition: 'Unserviceable / Broken: No longer works or is beyond economical repair',
    status: 'In Repair'
  },
  { from: 214, to: 215, category: 'Lights Splitter', description: 'DMX Splitter' },
  { from: 216, to: 218, category: 'Touring Case', description: "AD Flex 915'a Touring Case" },
  { from: 219, to: 220, category: 'Touring Case', description: 'PAR LED Touring Case' },
  {
    from: 221, to: 226, category: 'Active Speaker', description: "AD Flex 915'a Active Speaker", brand: 'AD',
    serials: ['00024915A1N024', '00024915A1N049', '00024915AN036', '00024915A1N050', '00024915AN092', '00024915AN187']
  },
  { from: 227, to: 228, category: '', description: '' },
  { from: 229, to: 234, category: 'Lights', description: 'PAR LED AMBER', brand: 'Focus' },
  { from: 235, to: 260, category: 'Lights', description: 'PAR LED RGB FULL COLOR', brand: 'Focus' },
  { from: 261, to: 285, category: 'Power Extension Cords', description: 'ROYAL EXTENSION CORD', brand: 'OMNI' },
  { from: 286, to: 289, category: 'Instrument Peripherals', description: 'DI BOX' },
  { from: 290, to: 291, category: 'Condencer Microphone', description: 'SAMSON Condences Microphone' },
  { from: 292, to: 292, category: 'Dynamic Micrphone', description: 'SAMSON Condences Microphone' },
  { from: 293, to: 298, category: 'Dynamic Micrphone', description: 'SAMSON Dynamic Microphone' },
  { from: 299, to: 299, category: 'Audio Peripherals', description: 'Snake Cable' },
  { from: 300, to: 301, category: 'Video Peripherals', description: 'Clicker' },
  { from: 302, to: 302, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 4' },
  { from: 303, to: 303, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 5' },
  { from: 304, to: 304, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 6' },
  { from: 305, to: 305, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 7' },
  { from: 306, to: 306, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 8' },
  { from: 307, to: 307, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 9' },
  { from: 308, to: 308, category: 'Video Peripherals', description: 'HDMI SPLITTER 1 x 10' },
  { from: 309, to: 311, category: 'Video Peripherals', description: 'VGA Splitter' },
  { from: 312, to: 319, category: 'Video Peripherals', description: 'HDMI TO VGA' },
  { from: 320, to: 324, category: 'Video Peripherals', description: 'USBC TO HDMI CONVERTER' },
  { from: 325, to: 328, category: 'Video Peripherals', description: 'MINI DISPLAY PORT HDMI' },
  { from: 329, to: 334, category: 'Video Peripherals', description: 'DISPLAY PORT TO HDMI' },
  { from: 335, to: 339, category: 'Video Peripherals', description: 'VGA TO HDMI CONVERTER' },
  { from: 340, to: 340, category: 'Video Peripherals', description: '' },
  { from: 341, to: 341, category: 'Video Peripherals', description: 'AD 20 Live Pro Digital Mixer', brand: 'AD' },
  { from: 342, to: 342, category: 'Video Peripherals', description: 'AD Nexus 48', brand: 'AD', serials: ['850009251129AE62'] },
  { from: 343, to: 343, category: 'Video Peripherals', description: 'AD PRO-8FX Analog Mixer', brand: 'AD' },
  { from: 344, to: 344, category: '', description: '' },
  { from: 345, to: 346, category: 'Audio Peripherals', description: 'Lyric Stand' },
  { from: 347, to: 348, category: 'Audio Peripherals', description: 'Crank Stand' },
  { from: 349, to: 357, category: 'Audio Peripherals', description: 'Speaker Stand' },
  { from: 358, to: 359, category: 'Lights Peripherals', description: 'Light Crank Stand' },
  { from: 360, to: 369, category: 'Audio Peripherals', description: 'Mic Stand' },
  {
    from: 370, to: 373, category: 'Active Speaker', description: "AD FLEX 925'A DUAL SPEAKER", brand: 'AD',
    serials: ['00025925A15036', '00025925A15008', '00025925A15034', '00025925A15007']
  },
  { from: 374, to: 376, category: 'Video Peripherals', description: 'Projector White Screen' },
  { from: 377, to: 377, category: 'Active Speaker', description: 'Old Microphone Stand' },
  { from: 378, to: 378, category: 'Active Speaker', description: 'Projector White Screen' },
  { from: 379, to: 379, category: 'Active Speaker', description: 'Mic Stand' },
  { from: 380, to: 383, category: 'Touring Case', description: "AD FLEX 925'A Dual Speaker Tourcase" },
  { from: 384, to: 385, category: 'Touring Case', description: 'PARLED TOURCASE' },
  { from: 386, to: 386, category: 'Touring Case', description: 'ACCESSORIES TOURCASE / EXTENSIONS' },
  { from: 387, to: 387, category: 'Touring Case', description: 'ACCESSORIES TOURCASE / MICROPHONE' },
  { from: 388, to: 388, category: 'Touring Case', description: 'PROJECTOR TOUR CASE' },
  { from: 389, to: 389, category: 'Touring Case', description: 'DIGITAL STAGE BOX TOURCASE' },
  { from: 390, to: 390, category: 'Touring Case', description: 'AD SUBWOOFER TOURCASE 1' },
  { from: 391, to: 391, category: 'Touring Case', description: 'AD SUBWOOFER TOURCASE 2' },
  { from: 392, to: 392, category: 'Touring Case', description: 'AD FLEX PRO ANALOG MIXER TOURCASE 1' },
  { from: 393, to: 393, category: 'Touring Case', description: 'AD FLEX PRO ANALOG MIXER TOURCASE 2' }
];

export function getPdfInventoryRows() {
  return groups.flatMap((group) => Array.from({ length: group.to - group.from + 1 }, (_, index) => {
    const assetTag = String(group.from + index).padStart(4, '0');
    const sourceCategory = group.category;
    const description = group.description;
    const name = description || `Unspecified equipment (${assetTag})`;
    const serialNumber = group.serials?.[index] || '';
    return {
      ...common,
      id: null,
      name,
      category: sourceCategory || 'Uncategorized',
      sourceCategory,
      sourceDescription: description,
      assetTag,
      serialNumber,
      company: group.company || common.company,
      assetType: group.assetType || common.assetType,
      brandModel: group.brand || '',
      department: group.department || common.department,
      assignedTo: group.assignedTo || common.assignedTo,
      location: group.location || common.location,
      purchaseDate: group.purchaseDate || common.purchaseDate,
      purchaseCost: group.purchaseCost || common.purchaseCost,
      inventoryCondition: group.inventoryCondition || common.inventoryCondition,
      status: group.status || common.status
    };
  }));
}