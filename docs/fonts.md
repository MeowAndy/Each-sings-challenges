# 内置中文字体

9 款内置字体可以直接用于姓名和歌词，支持离线预览和视频导出。无需单独安装，软件也不会把这些字体写入系统字体目录。

| 字体 | 选用建议 | 上游原文件 | 版权及许可 |
| --- | --- | --- | --- |
| Noto 简体黑体 | 字形规整，适合小字号人名和多行歌词。 | [NotoSansSC\[wght\].ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf) | [OFL.txt](../src/fonts/notosanssc/OFL.txt) |
| 霞鹜漫黑 | 笔画像马克笔，适合活泼的对唱。 | [LXGWMarkerGothic-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/lxgwmarkergothic/LXGWMarkerGothic-Regular.ttf) | [OFL.txt](../src/fonts/lxgwmarkergothic/OFL.txt) |
| 站酷小薇体 | 笔画收尾有装饰，适合复古风格。 | [ZCOOLXiaoWei-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zcoolxiaowei/ZCOOLXiaoWei-Regular.ttf) | [OFL.txt](../src/fonts/zcoolxiaowei/OFL.txt) |
| 站酷庆科黄油体 | 字形紧凑，适合短标题和较长的姓名。 | [ZCOOLQingKeHuangYou-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf) | [OFL.txt](../src/fonts/zcoolqingkehuangyou/OFL.txt) |
| 站酷快乐体 | 字形轻快，适合节奏活泼的歌词。 | [ZCOOLKuaiLe-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf) | [OFL.txt](../src/fonts/zcoolkuaile/OFL.txt) |
| 马善政毛笔楷书 | 厚重楷书，适合居中展示短句。 | [MaShanZheng-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/mashanzheng/MaShanZheng-Regular.ttf) | [OFL.txt](../src/fonts/mashanzheng/OFL.txt) |
| 龙藏体 | 书写感较强，适合舒缓的歌词。 | [LongCang-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/longcang/LongCang-Regular.ttf) | [OFL.txt](../src/fonts/longcang/OFL.txt) |
| 志莽行书 | 行书连贯，放大后更容易看清。 | [ZhiMangXing-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/zhimangxing/ZhiMangXing-Regular.ttf) | [OFL.txt](../src/fonts/zhimangxing/OFL.txt) |
| 流江毛笔草体 | 草书笔势鲜明，建议用于短句。 | [LiuJianMaoCao-Regular.ttf](https://github.com/google/fonts/blob/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/liujianmaocao/LiuJianMaoCao-Regular.ttf) | [OFL.txt](../src/fonts/liujianmaocao/OFL.txt) |

## 字符覆盖

所有字体均保留完整的上游 TTF 文件。实测每款的字符映射均覆盖 GB 2312 的 6,763 个汉字。较生僻的人名用字、繁体字或其他语言字符可能回退到系统字体，建议在导出前检查预览。

## 授权与分发

上述字体均来自 [Google Fonts 的 OFL 目录](https://github.com/google/fonts/tree/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl)，遵循 [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/)。可以免费用于商业视频，成片无需采用字体的许可协议。字体文件本身不可单独售卖，随软件分发时需保留每款字体的版权声明与许可证。以上授权仅涵盖表中列出的内置字体。使用系统字体或其他素材时，请核对各自的许可条件。

每款字体的原始授权文件都与对应字体一起存放在 [src/fonts](../src/fonts) 中。应用使用内部标识来区分字体，未修改字体文件或其保留名称。
