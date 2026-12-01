import { describe, expect, it } from 'vitest';
import { classifyOffer } from '../src/category';

describe('classifyOffer', () => {
  it.each([
    ['Karta graficzna MSI GeForce RTX 5080 Gaming Trio OC 16GB', 'Karty graficzne'],
    ['PNY RTX 5070Ti 16GB OC', 'Karty graficzne'],
    ['Procesor AMD Ryzen 7 9800X3D', 'Procesory'],
    ['Intel Core i5-14600K', 'Procesory'],
    ['Płyta główna MSI B760 GAMING PLUS WIFI DDR4', 'Płyty główne'],
    ['ASUS TUF GAMING B650-PLUS WIFI', 'Płyty główne'],
    ['GOODRAM DDR5 IRDM 32GB (2*16GB)/6400 CL32', 'Pamięć RAM'],
    ['Dysk SSD Samsung 990 Pro 2 TB M.2 PCIe', 'Dyski SSD i HDD'],
    ['Zasilacz do komputera Deepcool PF750 750W 80 Plus', 'Zasilacze'],
    ['Chłodzenie CPU Scythe Mugen 6', 'Obudowy i chłodzenie'],
    // The product type comes first, the specs after it.
    ['Laptop ASUS TUF Gaming A16 R7-260 16GB/512GB RTX5070', 'Laptopy'],
    ['Monitor MSI MAG 272QP QD-OLED 240 Hz', 'Monitory'],
    // A ready-made PC listed by its specs alone.
    ['G4M3R HERO 2.0 R7-7800X3D/32GB/1TB/RTX 5060', 'Komputery PC'],
    ['Procesor AMD Ryzen 7 8700G z grafiką Radeon 780M', 'Procesory'],
    ['Router TP-LINK Archer AX23', 'Sieć'],
    ['Słuchawki gamingowe SteelSeries Arctis Nova 5', 'Peryferia'],
    ['HyperX Cloud III headset', 'Peryferia'],
    ['Słuchawki bezprzewodowe Sony WH-1000XM6', 'TV i audio'],
    ['UGREEN Obudowa na dysk HDD/SSD 2,5" SATA III', 'Dyski SSD i HDD'],
    ['Obudowa komputerowa Lian Li Lancool 206', 'Obudowy i chłodzenie'],
    ['Gra planszowa Piatnik 80 Days', 'Poza elektroniką'],
    ['Odkurzacz bezprzewodowy Dyson V15', 'Poza elektroniką'],
  ])('%s -> %s', (title, expected) => expect(classifyOffer({ title })).toBe(expected));

  it('kategoria źródła spoza elektroniki rozstrzyga sama', () => {
    expect(classifyOffer({ title: 'Bluza Xbox', category: 'Moda' })).toBe('Poza elektroniką');
    expect(classifyOffer({ title: 'Mova V50 Ultra', category: 'Roboty sprzątające' }, true)).toBe('Poza elektroniką');
  });
  it('kategoria sklepu z typem produktu wygrywa z tytułem', () => {
    expect(classifyOffer({ title: 'Lenovo LOQ 15 - Ryzen 5 150 | 16GB | RTX5050', category: 'Laptopy' })).toBe('Laptopy');
  });
  it('nierozpoznany tytuł to elektronika tylko w sklepie z elektroniką albo w kategorii elektroniki', () => {
    expect(classifyOffer({ title: 'Lanberg panel 19" 1U' }, true)).toBe('Inna elektronika');
    expect(classifyOffer({ title: 'Lanberg panel 19" 1U' })).toBe('Poza elektroniką');
    expect(classifyOffer({ title: 'Baterie AA 10 szt.', category: 'Elektronika' })).toBe('Inna elektronika');
  });
});
