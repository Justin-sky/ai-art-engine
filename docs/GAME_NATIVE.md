# 在 AI 对话中运行本机游戏引擎

打开本地工程，进入「游戏开发」，选中识别出的原生工程。「试玩」页会显示工程版本、检测到的编辑器路径和该工程支持的操作。首次检测只读取工程信息，不会启动编辑器。「变更」可查看当前工程的 Git 修改，「历史」可回看本机检查记录。

## 先确认工程和编辑器

1. 检查所选工程与编辑器路径。多版本共存时建议手动选择匹配版本。首次安装的编辑器请先在桌面完成激活、组件安装和必要的登录。
2. 未检测到编辑器时，点「选择编辑器」，选择工程目录以外的本机可执行文件。Windows 上的 Unreal 需要选择 `UnrealEditor-Cmd.exe` 或 `UE4Editor-Cmd.exe`。手动选择在本次应用运行期间对该工程生效。
3. 也可以在启动 AI Art Engine 前为下表中的环境变量设置编辑器绝对路径。应用还会查找常用安装目录和系统 `PATH`。安装后可点「重新检测」。
4. 运行前先保存改动并关闭占用该工程的编辑器。系统对话框会列出本次操作、工程路径和可执行文件。只对可信工程选择「信任并运行一次」。编辑器能以当前用户权限执行工程脚本、安装依赖、修改缓存与工程元数据。

## 各引擎支持的操作

| 引擎              | 环境变量        | 准备与验证                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unity             | `UNITY_EDITOR`  | 根据 `ProjectSettings/ProjectVersion.txt` 检查编辑器版本。可运行[批处理编译检查](https://docs.unity3d.com/cn/2023.2/Manual/EditorCommandLineArguments.html)和 [EditMode、PlayMode 测试](https://docs.unity3d.com/Packages/com.unity.test-framework@1.4/manual/reference-command-line.html)。用例需要 Unity Test Framework。无图形模式适合脚本和逻辑测试，渲染效果需要另外检查。 |
| Godot 4           | `GODOT_EDITOR`  | [导入项目或导出调试包](https://docs.godotengine.org/en/stable/tutorials/editor/command_line_tutorial.html)。导出前安装匹配的模板，并在 `export_presets.cfg` 中保存含文件扩展名的导出路径。只沿用扩展名，输出写入新的报告目录。                                                                                                                                                  |
| Cocos Creator 3.x | `COCOS_CREATOR` | 工程的 `package.json` 需含 `creator.version`。执行 [Web Desktop 构建](https://docs.cocos.com/creator/3.8/manual/en/editor/publish/publish-in-command-line.html)，检查成功退出码 `36` 和本次生成的 `web-desktop/index.html`。                                                                                                                                                    |
| Unreal Engine     | `UNREAL_EDITOR` | 目录中需有唯一的 `.uproject`。启用 [Data Validation 插件](https://dev.epicgames.com/documentation/en-us/unreal-engine/data-validation-in-unreal-engine)，通过命令行检查资产。覆盖范围取决于工程注册的验证规则。                                                                                                                                                                 |

## 看结果与排查

- 每个工程一次只运行一个任务。切回相同工程可以继续查看运行状态。「停止任务」仅针对本次启动的进程。强制停止可能中断编辑器写入，请先确认任务确实停滞。
- Unity 返回 NUnit 报告后会显示用例统计。编辑器完全退出后才确定本次状态。如果长时间停留在释放工程阶段，可以定位并保存报告后停止。停止的任务会标记为已取消。缺少有效报告、没有通过任何用例或无法确认产物的任务会标记为未能验证。
- 点「定位报告目录」查看本次结果。每次运行都会在应用用户数据下新建独立的 `GameBuilds/<引擎>-<随机后缀>` 目录，任务结束后写入 `report.json`。Unity 的 `Editor.log`、测试的 `tests.xml` 及导出的 `output` 随实际操作生成。
- 「查看引擎日志」显示日志节选。错误指向工程内可访问的文件时，可以点击文件名和行号跳转。点「让 AI 排查」会把诊断摘要填入草稿。发送前请检查内容并移除敏感信息。
